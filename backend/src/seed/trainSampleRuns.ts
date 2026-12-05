import type {
  CustomMetricsInput,
  Incident,
  IncidentAnalysis,
  IncidentSeverity,
  IncidentStatus,
  RecoveryActionId,
  TriggerMetric,
} from '../types';

const API_BASE = (process.env.API_BASE_URL ?? 'http://localhost:5000/api').replace(/\/+$/, '');

interface Scenario {
  name: string;
  metric: TriggerMetric;
  level: IncidentSeverity;
  customMetrics: CustomMetricsInput;
  recoveryAction?: RecoveryActionId;
  finalStatus: IncidentStatus;
}

const SAMPLE_SCENARIOS: Scenario[] = [
  {
    name: 'Memory Bloat & GC Latency Drag (Resolved via Cache Flush)',
    metric: 'memoryPercent',
    level: 'warning',
    customMetrics: {
      cpuPercent: 51,
      memoryPercent: 86.5,
      latencyMs: 590,
      errorRatePercent: 0.5,
      requestsPerMinute: 1150,
    },
    recoveryAction: 'clear_demo_cache',
    finalStatus: 'resolved',
  },
  {
    name: 'Internal CPU Spin under Low RPM (Resolved via Service Restart)',
    metric: 'cpuPercent',
    level: 'critical',
    customMetrics: {
      cpuPercent: 95.8,
      memoryPercent: 54,
      latencyMs: 210,
      errorRatePercent: 0.3,
      requestsPerMinute: 240,
    },
    recoveryAction: 'restart_demo_service',
    finalStatus: 'resolved',
  },
  {
    name: 'Traffic Surge CPU Saturation (Resolved via Worker Scale-out)',
    metric: 'cpuPercent',
    level: 'critical',
    customMetrics: {
      cpuPercent: 94.6,
      memoryPercent: 72,
      latencyMs: 410,
      errorRatePercent: 0.9,
      requestsPerMinute: 2480,
    },
    recoveryAction: 'scale_demo_worker',
    finalStatus: 'resolved',
  },
  {
    name: 'Downstream Timeout & Pool Exhaustion (Resolved via Service Restart)',
    metric: 'latencyMs',
    level: 'critical',
    customMetrics: {
      cpuPercent: 66,
      memoryPercent: 70,
      latencyMs: 1380,
      errorRatePercent: 6.4,
      requestsPerMinute: 1640,
    },
    recoveryAction: 'restart_demo_service',
    finalStatus: 'resolved',
  },
  {
    name: 'Fast-Failing Upstream Error Spike (Investigating)',
    metric: 'errorRatePercent',
    level: 'critical',
    customMetrics: {
      cpuPercent: 44,
      memoryPercent: 55,
      latencyMs: 155,
      errorRatePercent: 10.8,
      requestsPerMinute: 1120,
    },
    finalStatus: 'investigating',
  },
  {
    name: 'Critical Memory Retention & Latency Drag (Open — DB-Trained)',
    metric: 'memoryPercent',
    level: 'critical',
    customMetrics: {
      cpuPercent: 69,
      memoryPercent: 96.2,
      latencyMs: 740,
      errorRatePercent: 1.1,
      requestsPerMinute: 980,
    },
    finalStatus: 'open',
  },
];

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = (await res.json()) as { success: boolean; data?: T; error?: { message: string } };
  if (!res.ok || !body.success || body.data === undefined) {
    throw new Error(`${path} failed (${res.status}): ${body.error?.message ?? 'Unknown error'}`);
  }
  return body.data;
}

async function run(): Promise<void> {
  const health = await apiJson<{ status: string; database: string }>('/health');
  console.info(`[train] API Health: ${health.status}, Database: ${health.database}`);

  if (health.database !== 'connected') {
    throw new Error('Database must be connected before running training scenarios.');
  }

  for (let i = 0; i < SAMPLE_SCENARIOS.length; i++) {
    const sc = SAMPLE_SCENARIOS[i];
    console.info(`\n[train] Scenario ${i + 1}/${SAMPLE_SCENARIOS.length}: ${sc.name}`);

    const { incident } = await apiJson<{ incident: Incident }>('/demo/anomaly', {
      method: 'POST',
      body: JSON.stringify({
        metric: sc.metric,
        level: sc.level,
        customMetrics: sc.customMetrics,
      }),
    });

    const { analysis } = await apiJson<{ analysis: IncidentAnalysis }>(
      `/incidents/${incident.id}/analyze`,
      {
        method: 'POST',
        body: JSON.stringify({ force: true }),
      }
    );
    console.info(`  -> Incident ID: ${incident.id}`);
    console.info(`  -> Summary: ${analysis.summary}`);
    console.info(`  -> Why: ${analysis.probableCause}`);

    if (sc.recoveryAction) {
      const { recovery } = await apiJson<{
        recovery: { actionId: string; status: string; verified: boolean };
      }>(`/incidents/${incident.id}/recovery/approve`, {
        method: 'POST',
        body: JSON.stringify({ actionId: sc.recoveryAction }),
      });
      console.info(
        `  -> Recovery: ${recovery.actionId} (status=${recovery.status}, verified=${String(recovery.verified)})`
      );
    }

    if (sc.finalStatus !== incident.status) {
      await apiJson<{ incident: Incident }>(`/incidents/${incident.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: sc.finalStatus }),
      });
    }
    console.info(`  -> Final Status: ${sc.finalStatus}`);
  }

  const dash = await apiJson<{ overallStatus: string; openIncidents: number }>('/dashboard');
  console.info(
    `\n[train] Completed ${SAMPLE_SCENARIOS.length} sample runs. OverallStatus=${dash.overallStatus}, OpenIncidents=${dash.openIncidents}`
  );
}

void run().catch((err) => {
  console.error('[train] Error:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
