import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { clearAnalysisCache } from './services/analysis/analyzer';
import { InMemorySentinelStore } from './services/persistence/inMemorySentinelStore';
import type {
  CreateIncidentInput,
  CreateRecoveryRecordInput,
  SentinelStore,
  UpdateIncidentInput,
} from './services/persistence/sentinelStore';
import type {
  Incident,
  IncidentAnalysis,
  IncidentStatus,
  MetricSnapshot,
  TriggerMetric,
} from './types';

function createInMemoryStore(): SentinelStore & { recoveryRecords: CreateRecoveryRecordInput[] } {
  const now = new Date();
  const metrics: MetricSnapshot[] = [
    {
      timestamp: new Date(now.getTime() - 30 * 60 * 1000).toISOString(),
      service: 'sentinel-demo-service',
      cpuPercent: 45,
      memoryPercent: 55,
      latencyMs: 140,
      errorRatePercent: 0.4,
      requestsPerMinute: 1200,
    },
    {
      timestamp: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString(),
      service: 'sentinel-demo-service',
      cpuPercent: 41,
      memoryPercent: 52,
      latencyMs: 130,
      errorRatePercent: 0.3,
      requestsPerMinute: 1100,
    },
  ];
  const incidents: Incident[] = [];
  const recoveryRecords: CreateRecoveryRecordInput[] = [];
  let seq = 1;

  return {
    recoveryRecords,
    async getLatestMetricSnapshot() {
      if (metrics.length === 0) return null;
      return [...metrics].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    },
    async getMetricSnapshotsSince(since: Date) {
      return metrics
        .filter((m) => new Date(m.timestamp).getTime() >= since.getTime())
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    },
    async insertMetricSnapshot(snapshot: MetricSnapshot) {
      metrics.push(snapshot);
      return snapshot;
    },
    async countOpenIncidents() {
      return incidents.filter((i) => i.status === 'open').length;
    },
    async listIncidents(status?: IncidentStatus, limit = 100) {
      const filtered = status ? incidents.filter((i) => i.status === status) : incidents;
      return [...filtered]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit);
    },
    async getIncidentById(id: string) {
      return incidents.find((i) => i.id === id) ?? null;
    },
    async findOpenIncident(service: string, triggerMetric: TriggerMetric) {
      return (
        incidents.find(
          (i) =>
            i.service === service &&
            i.triggerMetric === triggerMetric &&
            i.status === 'open'
        ) ?? null
      );
    },
    async createIncident(input: CreateIncidentInput) {
      const ts = new Date().toISOString();
      const created: Incident = {
        id: `inc-${seq++}`,
        ...input,
        createdAt: ts,
        updatedAt: ts,
      };
      incidents.push(created);
      return created;
    },
    async updateIncidentDetails(id: string, input: UpdateIncidentInput) {
      const found = incidents.find((i) => i.id === id);
      if (!found) return null;
      Object.assign(found, input, { updatedAt: new Date().toISOString() });
      return { ...found };
    },
    async updateIncidentStatus(
      id: string,
      statusOrPatch:
        | IncidentStatus
        | {
            status: IncidentStatus;
            severity?: 'warning' | 'critical';
            observedValue?: number;
            thresholdValue?: number;
            title?: string;
            description?: string;
          }
    ) {
      const found = incidents.find((i) => i.id === id);
      if (!found) return null;
      const patch =
        typeof statusOrPatch === 'string' ? { status: statusOrPatch } : statusOrPatch;
      Object.assign(found, patch, { updatedAt: new Date().toISOString() });
      return { ...found };
    },
    async saveIncidentAnalysis(id: string, analysis: IncidentAnalysis) {
      const found = incidents.find((i) => i.id === id);
      if (!found) return null;
      found.analysis = analysis;
      found.updatedAt = new Date().toISOString();
      return { ...found };
    },
    async createRecoveryRecord(record: CreateRecoveryRecordInput) {
      recoveryRecords.push(record);
    },
    async listRecoveryRecords(limit = 50) {
      return recoveryRecords
        .slice(-limit)
        .reverse()
        .map((r) => ({
          ...r,
          approvedAt: new Date().toISOString(),
        }));
    },
  };
}

describe('Project Sentinel API Integration Tests', () => {
  beforeEach(() => {
    clearAnalysisCache();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Simulated offline Ollama'))
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /api/health reports connected and disconnected database states accurately', async () => {
    const connectedApp = createApp({
      store: createInMemoryStore(),
      isDatabaseConnected: () => true,
      analyzerConfig: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2:3b', timeoutMs: 300 },
    });

    const okRes = await request(connectedApp).get('/api/health');
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({
      success: true,
      data: { status: 'ok', database: 'connected' },
    });

    const disconnectedApp = createApp({
      store: createInMemoryStore(),
      isDatabaseConnected: () => false,
      analyzerConfig: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2:3b', timeoutMs: 300 },
    });

    const discHealth = await request(disconnectedApp).get('/api/health');
    expect(discHealth.status).toBe(200);
    expect(discHealth.body).toEqual({
      success: true,
      data: { status: 'ok', database: 'disconnected' },
    });

    const discDash = await request(disconnectedApp).get('/api/dashboard');
    expect(discDash.status).toBe(503);
    expect(discDash.body.success).toBe(false);
    expect(discDash.body.error.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('allows same-origin requests via Host/X-Forwarded-Host and blocks untrusted origins', async () => {
    const app = createApp({
      store: createInMemoryStore(),
      isDatabaseConnected: () => true,
      analyzerConfig: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2:3b', timeoutMs: 300 },
    });

    const sameOriginRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://project-sample-git-main-prompt-pirates13.vercel.app')
      .set('X-Forwarded-Host', 'project-sample-git-main-prompt-pirates13.vercel.app');
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers['access-control-allow-origin']).toBe(
      'https://project-sample-git-main-prompt-pirates13.vercel.app'
    );

    const blockedRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com')
      .set('Host', 'project-sample-git-main-prompt-pirates13.vercel.app');
    expect(blockedRes.status).toBe(500);
  });

  it('returns 404 envelope for unknown routes and non-existent incidents', async () => {
    const app = createApp({
      store: createInMemoryStore(),
      isDatabaseConnected: () => true,
      analyzerConfig: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2:3b', timeoutMs: 300 },
    });

    const route404 = await request(app).get('/api/does-not-exist');
    expect(route404.status).toBe(404);
    expect(route404.body.success).toBe(false);
    expect(route404.body.error.code).toBe('NOT_FOUND');

    const inc404 = await request(app).get('/api/incidents/non-existent-id');
    expect(inc404.status).toBe(404);
    expect(inc404.body.success).toBe(false);
    expect(inc404.body.error.code).toBe('NOT_FOUND');
  });

  it('validates queries, customMetrics, and healthy custom inputs with Zod (400 VALIDATION_ERROR)', async () => {
    const app = createApp({
      store: createInMemoryStore(),
      isDatabaseConnected: () => true,
      analyzerConfig: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2:3b', timeoutMs: 300 },
    });

    const badMetrics = await request(app).get('/api/metrics?range=99d');
    expect(badMetrics.status).toBe(400);
    expect(badMetrics.body.success).toBe(false);
    expect(badMetrics.body.error.code).toBe('VALIDATION_ERROR');

    const badAnomaly = await request(app)
      .post('/api/demo/anomaly')
      .send({ metric: 'diskPercent', level: 'critical' });
    expect(badAnomaly.status).toBe(400);
    expect(badAnomaly.body.success).toBe(false);
    expect(badAnomaly.body.error.code).toBe('VALIDATION_ERROR');

    const outOfRangeCustom = await request(app)
      .post('/api/demo/anomaly')
      .send({
        metric: 'cpuPercent',
        level: 'critical',
        customMetrics: { cpuPercent: 140 },
      });
    expect(outOfRangeCustom.status).toBe(400);
    expect(outOfRangeCustom.body.error.code).toBe('VALIDATION_ERROR');

    // All healthy customMetrics should be rejected as non-anomalous
    const healthyCustom = await request(app)
      .post('/api/demo/anomaly')
      .send({
        metric: 'cpuPercent',
        level: 'warning',
        customMetrics: {
          cpuPercent: 45,
          memoryPercent: 50,
          latencyMs: 120,
          errorRatePercent: 0.2,
          requestsPerMinute: 900,
        },
      });
    expect(healthyCustom.status).toBe(400);
    expect(healthyCustom.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('runs complete workflow with customMetrics, deduplication, multi-metric analysis, recovery & status update', async () => {
    const store = createInMemoryStore();
    const app = createApp({
      store,
      isDatabaseConnected: () => true,
      analyzerConfig: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2:3b', timeoutMs: 300 },
    });

    // 1. Initial dashboard & metrics
    const dashRes = await request(app).get('/api/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.overallStatus).toBe('healthy');

    const metrics1h = await request(app).get('/api/metrics?range=1h');
    expect(metrics1h.status).toBe(200);
    expect(metrics1h.body.data.points).toHaveLength(1);

    const metrics6h = await request(app).get('/api/metrics?range=6h');
    expect(metrics6h.status).toBe(200);
    expect(metrics6h.body.data.points).toHaveLength(2);

    // 2. Trigger preset warning anomaly on cpuPercent
    const warnRes = await request(app)
      .post('/api/demo/anomaly')
      .send({ metric: 'cpuPercent', level: 'warning' });
    expect(warnRes.status).toBe(201);
    const incidentId = warnRes.body.data.incident.id as string;
    expect(warnRes.body.data.incident.severity).toBe('warning');

    // 3. Trigger custom anomaly on same metric (High CPU + Low RPM) -> updates same open incident!
    const customCritRes = await request(app)
      .post('/api/demo/anomaly')
      .send({
        metric: 'cpuPercent',
        level: 'critical',
        customMetrics: {
          cpuPercent: 95.8,
          memoryPercent: 54,
          latencyMs: 210,
          errorRatePercent: 0.3,
          requestsPerMinute: 240,
        },
      });
    expect(customCritRes.status).toBe(201);
    expect(customCritRes.body.data.incident.id).toBe(incidentId);
    expect(customCritRes.body.data.incident.severity).toBe('critical');
    expect(customCritRes.body.data.currentMetrics.requestsPerMinute).toBe(240);

    const listOpen = await request(app).get('/api/incidents?status=open');
    expect(listOpen.status).toBe(200);
    expect(listOpen.body.data.incidents).toHaveLength(1);

    // 4. Analyze incident -> should correlate High CPU + Low RPM (240 RPM)
    const analyzeRes = await request(app).post(`/api/incidents/${incidentId}/analyze`);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.data.analysis.summary).toContain('Internal Compute Spin');
    expect(analyzeRes.body.data.analysis.probableCause.toLowerCase()).toContain('low/flat traffic');

    // 5. Reject unknown recovery action, then approve allowlisted action
    const badRecovery = await request(app)
      .post(`/api/incidents/${incidentId}/recovery/approve`)
      .send({ actionId: 'drop_database' });
    expect(badRecovery.status).toBe(400);
    expect(badRecovery.body.error.code).toBe('INVALID_RECOVERY_ACTION');

    const okRecovery = await request(app)
      .post(`/api/incidents/${incidentId}/recovery/approve`)
      .send({ actionId: 'restart_demo_service' });
    expect(okRecovery.status).toBe(200);
    expect(okRecovery.body.data.recovery).toMatchObject({
      actionId: 'restart_demo_service',
      status: 'simulated',
      verified: true,
    });
    expect(store.recoveryRecords).toHaveLength(1);

    // 6. Update status to resolved -> syncs full observed resource snapshot and dashboard overallStatus
    const statusRes = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .send({ status: 'resolved' });
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.incident.status).toBe('resolved');

    const dashAfterResolve = await request(app).get('/api/dashboard');
    expect(dashAfterResolve.status).toBe(200);
    expect(dashAfterResolve.body.data.overallStatus).toBe('healthy');
    expect(dashAfterResolve.body.data.currentMetrics.cpuPercent).toBeLessThanOrEqual(80);

    // 7. Re-open resolved incident -> snapshot and dashboard overallStatus sync back to critical
    const reopenRes = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .send({ status: 'open' });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.incident.status).toBe('open');

    const dashAfterReopen = await request(app).get('/api/dashboard');
    expect(dashAfterReopen.status).toBe(200);
    expect(dashAfterReopen.body.data.overallStatus).toBe('critical');
    expect(dashAfterReopen.body.data.currentMetrics.cpuPercent).toBe(95.8);
  });

  it('serves seeded telemetry, anomaly injection, and analysis in memory-fallback mode when MongoDB is disconnected', async () => {
    const fallbackStore = new InMemorySentinelStore();
    const app = createApp({
      store: fallbackStore,
      isDatabaseConnected: () => false,
      useMemoryFallback: true,
      analyzerConfig: { model: 'gemini-2.5-flash', timeoutMs: 300 },
    });

    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({
      success: true,
      data: { status: 'ok', database: 'disconnected', storageMode: 'memory-fallback' },
    });

    const dashRes = await request(app).get('/api/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.openIncidents).toBe(1);
    expect(dashRes.body.data.recentIncidents.length).toBeGreaterThanOrEqual(3);

    const metricsRes = await request(app).get('/api/metrics?range=24h');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body.data.points).toHaveLength(288);

    const anomalyRes = await request(app)
      .post('/api/demo/anomaly')
      .send({ metric: 'cpuPercent', level: 'critical' });
    expect(anomalyRes.status).toBe(201);

    const incidentId = anomalyRes.body.data.incident.id as string;
    const analyzeRes = await request(app).post(`/api/incidents/${incidentId}/analyze`);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.data.analysis.summary).toContain('CRITICAL');
  });
});
