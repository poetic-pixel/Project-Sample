import type {
  Incident,
  IncidentSeverity,
  IncidentStatus,
  MetricSnapshot,
  TriggerMetric,
} from '../../types';
import { evaluateMetricSeverity, getBreachedThreshold } from './detector';
import { METRIC_THRESHOLDS, TRIGGER_METRICS } from './thresholds';

export interface StatusSyncPlan {
  incidentPatch: {
    status: IncidentStatus;
    severity?: IncidentSeverity;
    observedValue?: number;
    thresholdValue?: number;
    title?: string;
    description?: string;
  };
  snapshotToInsert: MetricSnapshot | null;
}

function buildSynthesizedSnapshot(incident: Incident, baseline: MetricSnapshot): MetricSnapshot {
  const snapshot: MetricSnapshot = {
    ...baseline,
    timestamp: incident.updatedAt,
    service: incident.service,
  };
  snapshot[incident.triggerMetric] = incident.observedValue;
  return snapshot;
}

function formatIncidentTitleAndDesc(
  service: string,
  metric: TriggerMetric,
  severity: IncidentSeverity,
  observedValue: number,
  thresholdValue: number,
  snapshot: MetricSnapshot
): { title: string; description: string } {
  const config = METRIC_THRESHOLDS[metric];
  const sevLabel = severity === 'critical' ? 'Critical' : 'Warning';
  return {
    title: `${sevLabel}: ${config.label} threshold breached on ${service}`,
    description: `Simulated telemetry observed ${config.label} at ${observedValue}${config.unit} (CPU ${snapshot.cpuPercent}%, Memory ${snapshot.memoryPercent}%, Latency ${snapshot.latencyMs}ms, Error Rate ${snapshot.errorRatePercent}%, ${snapshot.requestsPerMinute} RPM), exceeding the ${severity} threshold (> ${thresholdValue}${config.unit}).`,
  };
}

/**
 * Checks the full observed resource snapshot and active service incidents whenever
 * an incident's lifecycle status changes, keeping incident metadata and live telemetry in sync.
 */
export function planStatusSync(params: {
  incident: Incident;
  nextStatus: IncidentStatus;
  latestSnapshot: MetricSnapshot | null;
  allServiceIncidents: Incident[];
  learnedBaseline: MetricSnapshot;
  nowIso?: string;
}): StatusSyncPlan {
  const {
    incident,
    nextStatus,
    latestSnapshot,
    allServiceIncidents,
    learnedBaseline,
    nowIso = new Date().toISOString(),
  } = params;

  const baseSnapshot =
    latestSnapshot && latestSnapshot.service === incident.service
      ? { ...latestSnapshot }
      : buildSynthesizedSnapshot(incident, learnedBaseline);

  const activeOthers = allServiceIncidents.filter(
    (other) =>
      other.id !== incident.id &&
      other.service === incident.service &&
      (other.status === 'open' || other.status === 'investigating')
  );

  const activeOtherByMetric = new Map<TriggerMetric, Incident>();
  for (const active of activeOthers) {
    const existing = activeOtherByMetric.get(active.triggerMetric);
    if (!existing || active.updatedAt > existing.updatedAt) {
      activeOtherByMetric.set(active.triggerMetric, active);
    }
  }

  if (nextStatus === 'resolved') {
    const syncedSnapshot: MetricSnapshot = {
      ...baseSnapshot,
      timestamp: nowIso,
      service: incident.service,
    };

    for (const metric of TRIGGER_METRICS) {
      const otherActive = activeOtherByMetric.get(metric);
      if (otherActive) {
        syncedSnapshot[metric] = otherActive.observedValue;
      } else if (
        metric === incident.triggerMetric ||
        evaluateMetricSeverity(metric, syncedSnapshot[metric]) !== 'healthy'
      ) {
        syncedSnapshot[metric] = learnedBaseline[metric];
      }
    }

    if (activeOtherByMetric.size === 0) {
      syncedSnapshot.requestsPerMinute = learnedBaseline.requestsPerMinute;
    }

    return {
      incidentPatch: { status: 'resolved' },
      snapshotToInsert: syncedSnapshot,
    };
  }

  // Transitioning to 'open' or 'investigating': inspect the full observed snapshot
  const liveObserved = baseSnapshot[incident.triggerMetric];
  const liveSeverity = evaluateMetricSeverity(incident.triggerMetric, liveObserved);

  if (liveSeverity !== 'healthy' && latestSnapshot) {
    // Live full resource snapshot already has a breach for this triggerMetric -> sync incident to it
    const syncedThreshold = getBreachedThreshold(incident.triggerMetric, liveSeverity);
    const { title, description } = formatIncidentTitleAndDesc(
      incident.service,
      incident.triggerMetric,
      liveSeverity,
      liveObserved,
      syncedThreshold,
      baseSnapshot
    );

    // Also reconcile any stale un-incidented metric or missing active sibling metric in snapshot
    let needsSnapshotInsert = false;
    const syncedSnapshot: MetricSnapshot = {
      ...baseSnapshot,
      timestamp: nowIso,
      service: incident.service,
    };

    for (const metric of TRIGGER_METRICS) {
      if (metric === incident.triggerMetric) continue;
      const otherActive = activeOtherByMetric.get(metric);
      if (otherActive && syncedSnapshot[metric] !== otherActive.observedValue) {
        syncedSnapshot[metric] = otherActive.observedValue;
        needsSnapshotInsert = true;
      }
    }

    return {
      incidentPatch: {
        status: nextStatus,
        severity: liveSeverity,
        observedValue: liveObserved,
        thresholdValue: syncedThreshold,
        title,
        description,
      },
      snapshotToInsert: needsSnapshotInsert ? syncedSnapshot : null,
    };
  }

  // Re-opening or investigating when live snapshot is healthy/missing -> sync snapshot with incident breach
  const syncedSnapshot: MetricSnapshot = {
    ...baseSnapshot,
    timestamp: nowIso,
    service: incident.service,
  };
  syncedSnapshot[incident.triggerMetric] = incident.observedValue;

  for (const [metric, active] of activeOtherByMetric.entries()) {
    syncedSnapshot[metric] = active.observedValue;
  }

  return {
    incidentPatch: { status: nextStatus },
    snapshotToInsert: syncedSnapshot,
  };
}
