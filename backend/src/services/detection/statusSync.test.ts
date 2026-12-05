import { describe, expect, it } from 'vitest';
import type { Incident, MetricSnapshot } from '../../types';
import { planStatusSync } from './statusSync';

const baseline: MetricSnapshot = {
  timestamp: '2026-12-06T00:00:00.000Z',
  service: 'sentinel-demo-service',
  cpuPercent: 42,
  memoryPercent: 56,
  latencyMs: 145,
  errorRatePercent: 0.4,
  requestsPerMinute: 1200,
};

function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: 'inc-mem-1',
    title: 'Critical: Memory Utilization threshold breached on sentinel-demo-service',
    description: 'Memory breach',
    severity: 'critical',
    status: 'open',
    service: 'sentinel-demo-service',
    triggerMetric: 'memoryPercent',
    observedValue: 96.2,
    thresholdValue: 94,
    createdAt: '2026-12-06T00:05:00.000Z',
    updatedAt: '2026-12-06T00:05:00.000Z',
    ...overrides,
  };
}

describe('Snapshot-Aware Status Synchronization (planStatusSync)', () => {
  it('reconciles breached metrics back to healthy baseline on resolve when no active sibling incidents remain', () => {
    const incident = makeIncident();
    const latestSnapshot: MetricSnapshot = {
      timestamp: '2026-12-06T00:05:00.000Z',
      service: 'sentinel-demo-service',
      cpuPercent: 69,
      memoryPercent: 96.2,
      latencyMs: 740,
      errorRatePercent: 1.1,
      requestsPerMinute: 980,
    };

    const plan = planStatusSync({
      incident,
      nextStatus: 'resolved',
      latestSnapshot,
      allServiceIncidents: [incident],
      learnedBaseline: baseline,
      nowIso: '2026-12-06T00:10:00.000Z',
    });

    expect(plan.incidentPatch.status).toBe('resolved');
    expect(plan.snapshotToInsert).not.toBeNull();
    expect(plan.snapshotToInsert?.memoryPercent).toBe(56);
    expect(plan.snapshotToInsert?.latencyMs).toBe(145); // co-elevated latency normalized too
    expect(plan.snapshotToInsert?.requestsPerMinute).toBe(1200);
  });

  it('preserves active sibling incident metrics in snapshot when resolving one incident', () => {
    const memIncident = makeIncident();
    const errIncident = makeIncident({
      id: 'inc-err-1',
      triggerMetric: 'errorRatePercent',
      status: 'investigating',
      observedValue: 10.8,
      thresholdValue: 7,
    });

    const latestSnapshot: MetricSnapshot = {
      timestamp: '2026-12-06T00:05:00.000Z',
      service: 'sentinel-demo-service',
      cpuPercent: 69,
      memoryPercent: 96.2,
      latencyMs: 740,
      errorRatePercent: 10.8,
      requestsPerMinute: 980,
    };

    const plan = planStatusSync({
      incident: memIncident,
      nextStatus: 'resolved',
      latestSnapshot,
      allServiceIncidents: [memIncident, errIncident],
      learnedBaseline: baseline,
      nowIso: '2026-12-06T00:10:00.000Z',
    });

    expect(plan.snapshotToInsert?.memoryPercent).toBe(56);
    expect(plan.snapshotToInsert?.errorRatePercent).toBe(10.8);
    expect(plan.snapshotToInsert?.latencyMs).toBe(145);
  });

  it('syncs incident severity and observedValue with a live breached full resource snapshot when updating to investigating/open', () => {
    const warningIncident = makeIncident({
      severity: 'warning',
      observedValue: 84.5,
      thresholdValue: 82,
      status: 'open',
    });

    const liveEscalatedSnapshot: MetricSnapshot = {
      timestamp: '2026-12-06T00:08:00.000Z',
      service: 'sentinel-demo-service',
      cpuPercent: 62,
      memoryPercent: 95.8,
      latencyMs: 490,
      errorRatePercent: 0.9,
      requestsPerMinute: 1120,
    };

    const plan = planStatusSync({
      incident: warningIncident,
      nextStatus: 'investigating',
      latestSnapshot: liveEscalatedSnapshot,
      allServiceIncidents: [warningIncident],
      learnedBaseline: baseline,
    });

    expect(plan.incidentPatch.status).toBe('investigating');
    expect(plan.incidentPatch.severity).toBe('critical');
    expect(plan.incidentPatch.observedValue).toBe(95.8);
    expect(plan.incidentPatch.thresholdValue).toBe(94);
  });

  it('restores breach telemetry in snapshot if a resolved incident is re-opened while live snapshot is healthy', () => {
    const resolvedIncident = makeIncident({ status: 'resolved' });

    const plan = planStatusSync({
      incident: resolvedIncident,
      nextStatus: 'open',
      latestSnapshot: baseline,
      allServiceIncidents: [resolvedIncident],
      learnedBaseline: baseline,
      nowIso: '2026-12-06T00:12:00.000Z',
    });

    expect(plan.incidentPatch.status).toBe('open');
    expect(plan.snapshotToInsert?.memoryPercent).toBe(96.2);
  });
});
