import { IncidentModel } from '../models/Incident';
import { DEFAULT_SERVICE_NAME, MetricSnapshotModel } from '../models/MetricSnapshot';
import { SimulatedRecoveryRecordModel } from '../models/SimulatedRecoveryRecord';
import { generateMultiMetricDeterministicAnalysis } from '../services/analysis/analyzer';
import type { MetricSnapshot } from '../types';

function roundToOneDecimal(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface SeedSummary {
  seeded: boolean;
  metricsInserted: number;
  incidentsInserted: number;
  recoveriesInserted: number;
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
  const totalPoints = 288; // 24h at 5-minute intervals
  const intervalMs = 5 * 60 * 1000;

  const metricDocs: Array<{
    timestamp: Date;
    service: string;
    cpuPercent: number;
    memoryPercent: number;
    latencyMs: number;
    errorRatePercent: number;
    requestsPerMinute: number;
  }> = [];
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

  await MetricSnapshotModel.insertMany(metricDocs);

  const twoHoursAgo = new Date(nowMs - 2 * 60 * 60 * 1000);
  const thirtyFiveMinsAgo = new Date(nowMs - 35 * 60 * 1000);
  const fourHoursAgo = new Date(nowMs - 4 * 60 * 60 * 1000);

  const sampleIncidents = await IncidentModel.insertMany([
    {
      title: 'Warning: Memory Utilization threshold breached on sentinel-demo-service',
      description:
        'Simulated telemetry observed Memory Utilization at 84.6% (CPU 46%, Memory 84.6%, Latency 310ms, Error Rate 0.5%, 1180 RPM), exceeding the warning threshold (> 82%).',
      severity: 'warning',
      status: 'open',
      service: DEFAULT_SERVICE_NAME,
      triggerMetric: 'memoryPercent',
      observedValue: 84.6,
      thresholdValue: 82,
      createdAt: thirtyFiveMinsAgo,
      updatedAt: thirtyFiveMinsAgo,
    },
    {
      title: 'Warning: CPU Utilization threshold breached on sentinel-demo-service',
      description:
        'Simulated telemetry observed CPU Utilization at 83.2% (CPU 83.2%, Memory 61%, Latency 190ms, Error Rate 0.6%, 1780 RPM), exceeding the warning threshold (> 80%).',
      severity: 'warning',
      status: 'investigating',
      service: DEFAULT_SERVICE_NAME,
      triggerMetric: 'cpuPercent',
      observedValue: 83.2,
      thresholdValue: 80,
      createdAt: twoHoursAgo,
      updatedAt: twoHoursAgo,
    },
    {
      title: 'Warning: P95 Request Latency threshold breached on sentinel-demo-service',
      description:
        'Simulated telemetry observed P95 Request Latency at 640ms (CPU 68%, Memory 59%, Latency 640ms, Error Rate 0.7%, 1640 RPM), exceeding the warning threshold (> 500ms).',
      severity: 'warning',
      status: 'resolved',
      service: DEFAULT_SERVICE_NAME,
      triggerMetric: 'latencyMs',
      observedValue: 640,
      thresholdValue: 500,
      createdAt: fourHoursAgo,
      updatedAt: fourHoursAgo,
    },
  ]);

  const toSnapshot = (idx: number): MetricSnapshot => {
    const m = metricDocs[idx];
    return {
      timestamp: m.timestamp.toISOString(),
      service: m.service,
      cpuPercent: m.cpuPercent,
      memoryPercent: m.memoryPercent,
      latencyMs: m.latencyMs,
      errorRatePercent: m.errorRatePercent,
      requestsPerMinute: m.requestsPerMinute,
    };
  };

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
      snapshot: toSnapshot(totalPoints - 1 - 24),
    });
    await IncidentModel.findByIdAndUpdate(investigatingIncident._id, { $set: { analysis } });
  }

  const resolvedIncident = sampleIncidents[2];
  if (resolvedIncident) {
    const analysis = generateMultiMetricDeterministicAnalysis({
      incident: {
        id: String(resolvedIncident._id),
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
      snapshot: toSnapshot(totalPoints - 1 - 48),
    });
    await IncidentModel.findByIdAndUpdate(resolvedIncident._id, { $set: { analysis } });

    await SimulatedRecoveryRecordModel.create({
      incidentId: resolvedIncident._id,
      service: DEFAULT_SERVICE_NAME,
      actionId: 'clear_demo_cache',
      status: 'simulated',
      message: `[SIMULATED] Simulated cache flush completed cleanly; transient memory buffers released. (Target: ${DEFAULT_SERVICE_NAME}, Incident: ${String(resolvedIncident._id)}). No real infrastructure was modified.`,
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
