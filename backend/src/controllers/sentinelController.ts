import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_SERVICE_NAME } from '../models/MetricSnapshot';
import {
  analyzeIncident,
  computeLearnedBaseline,
  type AnalyzerConfig,
} from '../services/analysis/analyzer';
import {
  computeOverallHealth,
  createDemoAnomalySnapshot,
  detectIncidentCandidates,
} from '../services/detection/detector';
import { planOpenIncidentUpsert } from '../services/detection/incidentDeduplicator';
import { planStatusSync } from '../services/detection/statusSync';
import type { SentinelStore } from '../services/persistence/sentinelStore';
import { executeSimulatedRecovery } from '../services/recovery/recoveryService';
import type {
  CustomMetricsInput,
  Incident,
  IncidentSeverity,
  IncidentStatus,
  MetricRange,
  MetricSnapshot,
  RecoveryActionId,
  StorageMode,
  TriggerMetric,
} from '../types';
import { badRequestError, notFoundError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

const RANGE_MS: Record<MetricRange, number> = {
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
};

function createEmptyBaselineSnapshot(): MetricSnapshot {
  return {
    timestamp: new Date().toISOString(),
    service: DEFAULT_SERVICE_NAME,
    cpuPercent: 0,
    memoryPercent: 0,
    latencyMs: 0,
    errorRatePercent: 0,
    requestsPerMinute: 0,
  };
}

function selectCorrelatedSnapshot(
  incident: Incident,
  recentSnapshots: MetricSnapshot[],
  fallbackLatest: MetricSnapshot | null
): MetricSnapshot | null {
  const servicePoints = recentSnapshots.filter((s) => s.service === incident.service);
  if (servicePoints.length === 0) {
    return fallbackLatest;
  }

  const incidentTimeMs = new Date(incident.updatedAt).getTime();
  const matchingMetricPoints = servicePoints.filter(
    (s) => s[incident.triggerMetric] === incident.observedValue
  );

  const pool = matchingMetricPoints.length > 0 ? matchingMetricPoints : servicePoints;
  let best = pool[0];
  let bestDiff = Math.abs(new Date(best.timestamp).getTime() - incidentTimeMs);

  for (const point of pool) {
    const diff = Math.abs(new Date(point.timestamp).getTime() - incidentTimeMs);
    if (diff < bestDiff) {
      best = point;
      bestDiff = diff;
    }
  }

  return best;
}

export interface ControllerDeps {
  store: SentinelStore;
  isDatabaseConnected: () => boolean;
  isStoreAvailable?: () => boolean;
  getStorageMode?: () => StorageMode;
  analyzerConfig: AnalyzerConfig;
}

export function createSentinelController(deps: ControllerDeps) {
  const { store, isDatabaseConnected, getStorageMode, analyzerConfig } = deps;

  return {
    getHealth(_req: Request, res: Response): void {
      const storageMode = getStorageMode?.();
      sendSuccess(res, {
        status: 'ok' as const,
        database: isDatabaseConnected() ? ('connected' as const) : ('disconnected' as const),
        ...(storageMode ? { storageMode } : {}),
      });
    },

    async getDashboard(_req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const [latestMetric, openIncidents, recentIncidents] = await Promise.all([
          store.getLatestMetricSnapshot(),
          store.countOpenIncidents(),
          store.listIncidents(undefined, 5),
        ]);

        const currentMetrics = latestMetric ?? createEmptyBaselineSnapshot();
        const overallStatus = computeOverallHealth(currentMetrics);

        sendSuccess(res, {
          currentMetrics,
          overallStatus,
          openIncidents,
          recentIncidents,
        });
      } catch (err) {
        next(err);
      }
    },

    async getMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const range = (req.query.range as MetricRange | undefined) ?? '1h';
        const since = new Date(Date.now() - RANGE_MS[range]);
        const points = await store.getMetricSnapshotsSince(since);

        sendSuccess(res, { points });
      } catch (err) {
        next(err);
      }
    },

    async getIncidents(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const status = req.query.status as IncidentStatus | undefined;
        const incidents = await store.listIncidents(status);

        sendSuccess(res, { incidents });
      } catch (err) {
        next(err);
      }
    },

    async getIncidentById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = String(req.params.id);
        const incident = await store.getIncidentById(id);
        if (!incident) {
          throw notFoundError(`Incident "${id}" not found.`);
        }

        sendSuccess(res, { incident });
      } catch (err) {
        next(err);
      }
    },

    async updateIncidentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = String(req.params.id);
        const { status } = req.body as { status: IncidentStatus };

        const incident = await store.getIncidentById(id);
        if (!incident) {
          throw notFoundError(`Incident "${id}" not found.`);
        }

        const since24h = new Date(Date.now() - RANGE_MS['24h']);
        const [recentSnapshots, latestSnapshot, allIncidents] = await Promise.all([
          store.getMetricSnapshotsSince(since24h),
          store.getLatestMetricSnapshot(),
          store.listIncidents(undefined, 100),
        ]);

        const baseline = computeLearnedBaseline(recentSnapshots);
        const learnedBaselineSnapshot: MetricSnapshot = {
          timestamp: new Date().toISOString(),
          service: incident.service,
          cpuPercent: baseline.cpuPercent,
          memoryPercent: baseline.memoryPercent,
          latencyMs: baseline.latencyMs,
          errorRatePercent: baseline.errorRatePercent,
          requestsPerMinute: baseline.requestsPerMinute,
        };

        const syncPlan = planStatusSync({
          incident,
          nextStatus: status,
          latestSnapshot,
          allServiceIncidents: allIncidents,
          learnedBaseline: learnedBaselineSnapshot,
        });

        if (syncPlan.snapshotToInsert) {
          await store.insertMetricSnapshot(syncPlan.snapshotToInsert);
        }

        const updated = await store.updateIncidentStatus(id, syncPlan.incidentPatch);
        if (!updated) {
          throw notFoundError(`Incident "${id}" not found.`);
        }

        sendSuccess(res, { incident: updated });
      } catch (err) {
        next(err);
      }
    },

    async analyzeIncidentById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = String(req.params.id);
        const incident = await store.getIncidentById(id);
        if (!incident) {
          throw notFoundError(`Incident "${id}" not found.`);
        }

        const body = (req.body ?? {}) as { force?: boolean };
        const since24h = new Date(Date.now() - RANGE_MS['24h']);
        const [recentSnapshots, latestSnapshot, historicalIncidents, historicalRecoveries] =
          await Promise.all([
            store.getMetricSnapshotsSince(since24h),
            store.getLatestMetricSnapshot(),
            store.listIncidents(undefined, 100),
            store.listRecoveryRecords(100),
          ]);

        const correlatedSnapshot = selectCorrelatedSnapshot(
          incident,
          recentSnapshots,
          latestSnapshot
        );

        const analysis = await analyzeIncident(
          {
            incident,
            snapshot: correlatedSnapshot,
            recentSnapshots,
            historicalIncidents,
            historicalRecoveries,
            force: Boolean(body.force),
          },
          analyzerConfig
        );

        await store.saveIncidentAnalysis(incident.id, analysis);

        sendSuccess(res, { analysis });
      } catch (err) {
        next(err);
      }
    },

    async approveRecovery(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const id = String(req.params.id);
        const incident = await store.getIncidentById(id);
        if (!incident) {
          throw notFoundError(`Incident "${id}" not found.`);
        }

        const { actionId } = req.body as { actionId: RecoveryActionId };
        const recovery = await executeSimulatedRecovery(incident, actionId, (record) =>
          store.createRecoveryRecord(record)
        );

        sendSuccess(res, { recovery });
      } catch (err) {
        next(err);
      }
    },

    async triggerDemoAnomaly(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const { metric, level, customMetrics } = req.body as {
          metric: TriggerMetric;
          level: IncidentSeverity;
          customMetrics?: CustomMetricsInput;
        };

        const snapshotInput = createDemoAnomalySnapshot(metric, level, customMetrics);
        const candidates = detectIncidentCandidates(snapshotInput);
        const targetCandidate =
          candidates.find((c) => c.triggerMetric === metric) ?? candidates[0];

        if (!targetCandidate) {
          throw badRequestError(
            'Submitted resource metrics did not breach any warning or critical threshold. Increase at least one monitored metric past its warning limit.',
            'VALIDATION_ERROR'
          );
        }

        const currentMetrics = await store.insertMetricSnapshot(snapshotInput);
        const existingOpen = await store.findOpenIncident(
          targetCandidate.service,
          targetCandidate.triggerMetric
        );
        const plan = planOpenIncidentUpsert(existingOpen, targetCandidate);

        const incident =
          plan.action === 'update' && plan.targetIncidentId
            ? await store.updateIncidentDetails(plan.targetIncidentId, {
                title: plan.payload.title,
                description: plan.payload.description,
                severity: plan.payload.severity,
                observedValue: plan.payload.observedValue,
                thresholdValue: plan.payload.thresholdValue,
              })
            : await store.createIncident(plan.payload);

        if (!incident) {
          throw notFoundError('Failed to persist incident update.');
        }

        sendSuccess(res, { incident, currentMetrics }, 201);
      } catch (err) {
        next(err);
      }
    },
  };
}
