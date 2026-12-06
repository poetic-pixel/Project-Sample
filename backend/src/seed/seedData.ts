import { IncidentModel } from '../models/Incident';
import { DEFAULT_SERVICE_NAME, MetricSnapshotModel } from '../models/MetricSnapshot';
import { SimulatedRecoveryRecordModel } from '../models/SimulatedRecoveryRecord';
import { generateMultiMetricDeterministicAnalysis } from '../services/analysis/analyzer';
import type { SimulatedRecoveryAudit } from '../services/persistence/sentinelStore';
import type { Incident, MetricSnapshot } from '../types';

function roundToOneDecimal(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface SeedSummary {
  seeded: boolean;
  metricsInserted: number;
  incidentsInserted: number;
  recoveriesInserted: number;
}

export interface SeedMetricDoc {
  timestamp: Date;
  service: string;
  cpuPercent: number;
  memoryPercent: number;
  latencyMs: number;
  errorRatePercent: number;
  requestsPerMinute: number;
}

export interface SeedDataset {
  metricSnapshots: MetricSnapshot[];
  incidents: Incident[];
  recoveryRecords: SimulatedRecoveryAudit[];
}

function toMetricSnapshot(doc: SeedMetricDoc): MetricSnapshot {
  return {
    timestamp: doc.timestamp.toISOString(),
    service: doc.service,
    cpuPercent: doc.cpuPercent,
    memoryPercent: doc.memoryPercent,
    latencyMs: doc.latencyMs,
    errorRatePercent: doc.errorRatePercent,
    requestsPerMinute: doc.requestsPerMinute,
  };
}

function buildSeedMetricDocs(nowMs: number): SeedMetricDoc[] {
  const totalPoints = 288; // 24h at 5-minute intervals
  const intervalMs = 5 * 60 * 1000;
  const metricDocs: SeedMetricDoc[] = [];

  for (let i = totalPoints - 1; i >= 0; i--) {
    const pointTime = new Date(nowMs - i * intervalMs);
    const phase = (totalPoints - i) / 14;

    let cpu = 41 + Math.sin(phase) * 9 + Math.cos(phase * 0.4) * 5;
    let memory = 57 + Math.sin(phase * 0.6) * 6;
    let latency = 145 + Math.cos(phase * 1.1) * 24;
    let errorRate = 0.4 + Math.abs(Math.sin(phase * 0.7)) * 0.4;
    let rpm = 1180 + Math.sin(phase * 0.8) * 260;

    // Historical resolved latency spike ~4 hours ago
    if (i >= 46 && i <= 49) {
      latency = 640;
      cpu = 68;
      rpm = 1640;
    }

    // Historical investigating CPU spike ~2 hours ago
    if (i >= 23 && i <= 25) {
      cpu = 83.2;
      rpm = 1780;
    }

    // Recent memory pressure ~35 minutes ago (matches open warning incident)
    if (i >= 5 && i <= 7) {
      memory = 84.6;
      latency = 310;
    }

    metricDocs.push({
      timestamp: pointTime,
      service: DEFAULT_SERVICE_NAME,
      cpuPercent: roundToOneDecimal(Math.min(99, Math.max(5, cpu))),
      memoryPercent: roundToOneDecimal(Math.min(99, Math.max(10, memory))),
      latencyMs: Math.round(Math.max(20, latency)),
      errorRatePercent: roundToOneDecimal(Math.min(99, Math.max(0.1, errorRate))),
      requestsPerMinute: Math.round(Math.max(100, rpm)),
    });
  }

  return metricDocs;
}

function buildSeedIncidentDefinitions(nowMs: number) {
  const twoHoursAgo = new Date(nowMs - 2 * 60 * 60 * 1000);
  const thirtyFiveMinsAgo = new Date(nowMs - 35 * 60 * 1000);
  const fourHoursAgo = new Date(nowMs - 4 * 60 * 60 * 1000);

  return [
    {
      title: 'Warning: Memory Utilization threshold breached on sentinel-demo-service',
      description:
        'Simulated telemetry observed Memory Utilization at 84.6% (CPU 46%, Memory 84.6%, Latency 310ms, Error Rate 0.5%, 1180 RPM), exceeding the warning threshold (> 82%).',
      severity: 'warning' as const,
      status: 'open' as const,
      service: DEFAULT_SERVICE_NAME,
      triggerMetric: 'memoryPercent' as const,
      observedValue: 84.6,
      thresholdValue: 82,
      createdAt: thirtyFiveMinsAgo,
      updatedAt: thirtyFiveMinsAgo,
    },
    {
      title: 'Warning: CPU Utilization threshold breached on sentinel-demo-service',
      description:
        'Simulated telemetry observed CPU Utilization at 83.2% (CPU 83.2%, Memory 61%, Latency 190ms, Error Rate 0.6%, 1780 RPM), exceeding the warning threshold (> 80%).',
      severity: 'warning' as const,
      status: 'investigating' as const,
      service: DEFAULT_SERVICE_NAME,
      triggerMetric: 'cpuPercent' as const,
      observedValue: 83.2,
      thresholdValue: 80,
      createdAt: twoHoursAgo,
      updatedAt: twoHoursAgo,
    },
    {
      title: 'Warning: P95 Request Latency threshold breached on sentinel-demo-service',
      description:
        'Simulated telemetry observed P95 Request Latency at 640ms (CPU 68%, Memory 59%, Latency 640ms, Error Rate 0.7%, 1640 RPM), exceeding the warning threshold (> 500ms).',
      severity: 'warning' as const,
      status: 'resolved' as const,
      service: DEFAULT_SERVICE_NAME,
      triggerMetric: 'latencyMs' as const,
      observedValue: 640,
      thresholdValue: 500,
      createdAt: fourHoursAgo,
      updatedAt: fourHoursAgo,
    },
  ];
}

function buildResolvedRecoveryMessage(incidentId: string): string {
  return `[SIMULATED] Simulated cache flush completed cleanly; transient memory buffers released. (Target: ${DEFAULT_SERVICE_NAME}, Incident: ${incidentId}). No real infrastructure was modified.`;
}

/**
 * Generates an initial 24h simulated dataset (metrics, incidents with analyses, and recovery audit)
 * shared by both MongoDB auto-seeding and the in-memory fallback store.
 */
export function buildSeedDataset(nowMs = Date.now()): SeedDataset {
  const metricDocs = buildSeedMetricDocs(nowMs);
  const metricSnapshots = metricDocs.map(toMetricSnapshot);
  const totalPoints = metricSnapshots.length;
  const definitions = buildSeedIncidentDefinitions(nowMs);

  const incidents: Incident[] = definitions.map((def, index) => ({
    id: `seed-inc-${index + 1}`,
    title: def.title,
    description: def.description,
    severity: def.severity,
    status: def.status,
    service: def.service,
    triggerMetric: def.triggerMetric,
    observedValue: def.observedValue,
    thresholdValue: def.thresholdValue,
    createdAt: def.createdAt.toISOString(),
    updatedAt: def.updatedAt.toISOString(),
  }));

  if (incidents[1]) {
    incidents[1].analysis = generateMultiMetricDeterministicAnalysis({
      incident: incidents[1],
      snapshot: metricSnapshots[totalPoints - 1 - 24],
    });
  }

  const recoveryRecords: SimulatedRecoveryAudit[] = [];
  if (incidents[2]) {
    incidents[2].analysis = generateMultiMetricDeterministicAnalysis({
      incident: incidents[2],
      snapshot: metricSnapshots[totalPoints - 1 - 48],
    });
    recoveryRecords.push({
      incidentId: incidents[2].id,
      service: DEFAULT_SERVICE_NAME,
      actionId: 'clear_demo_cache',
      status: 'simulated',
      message: buildResolvedRecoveryMessage(incidents[2].id),
      verified: true,
      approvedAt: new Date(nowMs - 3.8 * 60 * 60 * 1000).toISOString(),
    });
  }

  return { metricSnapshots, incidents, recoveryRecords };
}

/**
 * Idempotently seeds simulated 24-hour historical telemetry, sample incidents,
 * and a sample simulated recovery record when the database collections are empty.
 */
export async function seedDatabaseIfEmpty(): Promise<SeedSummary> {
  const [existingMetrics, existingIncidents] = await Promise.all([
    MetricSnapshotModel.countDocuments(),
    IncidentModel.countDocuments(),
  ]);

  if (existingMetrics > 0 || existingIncidents > 0) {
    return {
      seeded: false,
      metricsInserted: 0,
      incidentsInserted: 0,
      recoveriesInserted: 0,
    };
  }

  const nowMs = Date.now();
  const metricDocs = buildSeedMetricDocs(nowMs);
  const totalPoints = metricDocs.length;

  await MetricSnapshotModel.insertMany(metricDocs);

  const sampleIncidents = await IncidentModel.insertMany(buildSeedIncidentDefinitions(nowMs));

  const investigatingIncident = sampleIncidents[1];
  if (investigatingIncident) {
    const analysis = generateMultiMetricDeterministicAnalysis({
      incident: {
        id: String(investigatingIncident._id),
        title: investigatingIncident.title,
        description: investigatingIncident.description,
        severity: investigatingIncident.severity,
        status: investigatingIncident.status,
        service: investigatingIncident.service,
        triggerMetric: investigatingIncident.triggerMetric,
        observedValue: investigatingIncident.observedValue,
        thresholdValue: investigatingIncident.thresholdValue,
        createdAt: investigatingIncident.createdAt.toISOString(),
        updatedAt: investigatingIncident.updatedAt.toISOString(),
      },
      snapshot: toMetricSnapshot(metricDocs[totalPoints - 1 - 24]),
    });
    await IncidentModel.findByIdAndUpdate(investigatingIncident._id, { $set: { analysis } });
  }

  const resolvedIncident = sampleIncidents[2];
  if (resolvedIncident) {
    const resolvedId = String(resolvedIncident._id);
    const analysis = generateMultiMetricDeterministicAnalysis({
      incident: {
        id: resolvedId,
        title: resolvedIncident.title,
        description: resolvedIncident.description,
        severity: resolvedIncident.severity,
        status: resolvedIncident.status,
        service: resolvedIncident.service,
        triggerMetric: resolvedIncident.triggerMetric,
        observedValue: resolvedIncident.observedValue,
        thresholdValue: resolvedIncident.thresholdValue,
        createdAt: resolvedIncident.createdAt.toISOString(),
        updatedAt: resolvedIncident.updatedAt.toISOString(),
      },
      snapshot: toMetricSnapshot(metricDocs[totalPoints - 1 - 48]),
    });
    await IncidentModel.findByIdAndUpdate(resolvedIncident._id, { $set: { analysis } });

    await SimulatedRecoveryRecordModel.create({
      incidentId: resolvedIncident._id,
      service: DEFAULT_SERVICE_NAME,
      actionId: 'clear_demo_cache',
      status: 'simulated',
      message: buildResolvedRecoveryMessage(resolvedId),
      verified: true,
      approvedAt: new Date(nowMs - 3.8 * 60 * 60 * 1000),
    });
  }

  return {
    seeded: true,
    metricsInserted: metricDocs.length,
    incidentsInserted: sampleIncidents.length,
    recoveriesInserted: 1,
  };
}
