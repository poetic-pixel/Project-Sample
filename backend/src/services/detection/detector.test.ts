import { describe, expect, it } from 'vitest';
import {
  computeOverallHealth,
  createDemoAnomalySnapshot,
  detectIncidentCandidates,
  evaluateMetricSeverity,
} from './detector';
import { planOpenIncidentUpsert } from './incidentDeduplicator';

describe('Threshold Detection (Strict > Comparisons)', () => {
  it('enforces exact boundaries for cpuPercent (Warning > 80, Critical > 92)', () => {
    expect(evaluateMetricSeverity('cpuPercent', 80)).toBe('healthy');
    expect(evaluateMetricSeverity('cpuPercent', 80.1)).toBe('warning');
    expect(evaluateMetricSeverity('cpuPercent', 92)).toBe('warning');
    expect(evaluateMetricSeverity('cpuPercent', 92.1)).toBe('critical');
  });

  it('enforces exact boundaries for memoryPercent (Warning > 82, Critical > 94)', () => {
    expect(evaluateMetricSeverity('memoryPercent', 82)).toBe('healthy');
    expect(evaluateMetricSeverity('memoryPercent', 82.1)).toBe('warning');
    expect(evaluateMetricSeverity('memoryPercent', 94)).toBe('warning');
    expect(evaluateMetricSeverity('memoryPercent', 94.1)).toBe('critical');
  });

  it('enforces exact boundaries for latencyMs (Warning > 500, Critical > 1000)', () => {
    expect(evaluateMetricSeverity('latencyMs', 500)).toBe('healthy');
    expect(evaluateMetricSeverity('latencyMs', 501)).toBe('warning');
    expect(evaluateMetricSeverity('latencyMs', 1000)).toBe('warning');
    expect(evaluateMetricSeverity('latencyMs', 1001)).toBe('critical');
  });

  it('enforces exact boundaries for errorRatePercent (Warning > 3, Critical > 7)', () => {
    expect(evaluateMetricSeverity('errorRatePercent', 3)).toBe('healthy');
    expect(evaluateMetricSeverity('errorRatePercent', 3.1)).toBe('warning');
    expect(evaluateMetricSeverity('errorRatePercent', 7)).toBe('warning');
    expect(evaluateMetricSeverity('errorRatePercent', 7.1)).toBe('critical');
  });

  it('computes overall health prioritizing critical > warning > healthy', () => {
    expect(
      computeOverallHealth({
        cpuPercent: 80,
        memoryPercent: 82,
        latencyMs: 500,
        errorRatePercent: 3,
      })
    ).toBe('healthy');

    expect(
      computeOverallHealth({
        cpuPercent: 81,
        memoryPercent: 50,
        latencyMs: 200,
        errorRatePercent: 1,
      })
    ).toBe('warning');

    expect(
      computeOverallHealth({
        cpuPercent: 81,
        memoryPercent: 50,
        latencyMs: 1001,
        errorRatePercent: 1,
      })
    ).toBe('critical');
  });

  it('supports custom resource consumption profiles alongside preset spikes', () => {
    const customSnapshot = createDemoAnomalySnapshot('cpuPercent', 'critical', {
      cpuPercent: 95.5,
      memoryPercent: 88.2,
      latencyMs: 650,
      errorRatePercent: 1.2,
      requestsPerMinute: 240,
    });

    expect(customSnapshot.cpuPercent).toBe(95.5);
    expect(customSnapshot.memoryPercent).toBe(88.2);
    expect(customSnapshot.requestsPerMinute).toBe(240);

    const candidates = detectIncidentCandidates(customSnapshot);
    expect(candidates.map((c) => c.triggerMetric)).toEqual([
      'cpuPercent',
      'memoryPercent',
      'latencyMs',
    ]);
  });
});

describe('Duplicate Open Incident Prevention', () => {
  const candidate = detectIncidentCandidates(
    createDemoAnomalySnapshot('cpuPercent', 'critical')
  )[0];

  it('plans create when no open incident exists', () => {
    const plan = planOpenIncidentUpsert(null, candidate);
    expect(plan.action).toBe('create');
    expect(plan.payload.status).toBe('open');
    expect(plan.payload.severity).toBe('critical');
  });

  it('plans update when an open incident already exists for the same service + triggerMetric', () => {
    const plan = planOpenIncidentUpsert(
      {
        id: 'inc-123',
        service: 'sentinel-demo-service',
        triggerMetric: 'cpuPercent',
        severity: 'warning',
        status: 'open',
      },
      candidate
    );

    expect(plan.action).toBe('update');
    expect(plan.targetIncidentId).toBe('inc-123');
    expect(plan.payload.severity).toBe('critical');
  });

  it('retains critical severity if existing open incident is critical and new observation is warning', () => {
    const warningCandidate = detectIncidentCandidates(
      createDemoAnomalySnapshot('cpuPercent', 'warning')
    )[0];

    const plan = planOpenIncidentUpsert(
      {
        id: 'inc-123',
        service: 'sentinel-demo-service',
        triggerMetric: 'cpuPercent',
        severity: 'critical',
        status: 'open',
      },
      warningCandidate
    );

    expect(plan.action).toBe('update');
    expect(plan.payload.severity).toBe('critical');
  });

  it('plans create when existing incident is resolved or for a different metric', () => {
    const resolvedPlan = planOpenIncidentUpsert(
      {
        id: 'inc-old',
        service: 'sentinel-demo-service',
        triggerMetric: 'cpuPercent',
        severity: 'warning',
        status: 'resolved',
      },
      candidate
    );
    expect(resolvedPlan.action).toBe('create');

    const otherMetricPlan = planOpenIncidentUpsert(
      {
        id: 'inc-mem',
        service: 'sentinel-demo-service',
        triggerMetric: 'memoryPercent',
        severity: 'warning',
        status: 'open',
      },
      candidate
    );
    expect(otherMetricPlan.action).toBe('create');
  });
});
