import { buildSeedDataset } from '../../seed/seedData';
import type {
  Incident,
  IncidentAnalysis,
  IncidentStatus,
  MetricSnapshot,
  TriggerMetric,
} from '../../types';
import { mongoSentinelStore } from './mongoSentinelStore';
import type {
  CreateIncidentInput,
  CreateRecoveryRecordInput,
  SentinelStore,
  SimulatedRecoveryAudit,
  UpdateIncidentInput,
  UpdateIncidentStatusInput,
} from './sentinelStore';

function cloneIncident(incident: Incident): Incident {
  return {
    ...incident,
    analysis: incident.analysis
      ? {
          summary: incident.analysis.summary,
          probableCause: incident.analysis.probableCause,
          recommendations: [...incident.analysis.recommendations],
        }
      : undefined,
  };
}

/**
 * Seeded in-memory SentinelStore used automatically when MongoDB Atlas is unavailable,
 * allowing the full demo workflow to operate without requiring database credentials.
 */
export class InMemorySentinelStore implements SentinelStore {
  private metrics: MetricSnapshot[] = [];
  private incidents: Incident[] = [];
  private recoveryRecords: SimulatedRecoveryAudit[] = [];
  private seq = 1;
  private initialized = false;

  private ensureInitialized(): void {
    if (this.initialized) return;
    const seed = buildSeedDataset();
    this.metrics = seed.metricSnapshots.map((m) => ({ ...m }));
    this.incidents = seed.incidents.map(cloneIncident);
    this.recoveryRecords = seed.recoveryRecords.map((r) => ({ ...r }));
    this.initialized = true;
  }

  async getLatestMetricSnapshot(): Promise<MetricSnapshot | null> {
    this.ensureInitialized();
    if (this.metrics.length === 0) return null;
    const latest = [...this.metrics].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    return { ...latest };
  }

  async getMetricSnapshotsSince(since: Date): Promise<MetricSnapshot[]> {
    this.ensureInitialized();
    const sinceMs = since.getTime();
    return this.metrics
      .filter((m) => new Date(m.timestamp).getTime() >= sinceMs)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
      .map((m) => ({ ...m }));
  }

  async insertMetricSnapshot(snapshot: MetricSnapshot): Promise<MetricSnapshot> {
    this.ensureInitialized();
    const copy = { ...snapshot };
    this.metrics.push(copy);
    return { ...copy };
  }

  async countOpenIncidents(): Promise<number> {
    this.ensureInitialized();
    return this.incidents.filter((i) => i.status === 'open').length;
  }

  async listIncidents(status?: IncidentStatus, limit = 100): Promise<Incident[]> {
    this.ensureInitialized();
    const filtered = status ? this.incidents.filter((i) => i.status === status) : this.incidents;
    return [...filtered]
      .sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt)
      )
      .slice(0, limit)
      .map(cloneIncident);
  }

  async getIncidentById(id: string): Promise<Incident | null> {
    this.ensureInitialized();
    const found = this.incidents.find((i) => i.id === id);
    return found ? cloneIncident(found) : null;
  }

  async findOpenIncident(service: string, triggerMetric: TriggerMetric): Promise<Incident | null> {
    this.ensureInitialized();
    const matches = this.incidents
      .filter(
        (i) => i.service === service && i.triggerMetric === triggerMetric && i.status === 'open'
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return matches[0] ? cloneIncident(matches[0]) : null;
  }

  async createIncident(input: CreateIncidentInput): Promise<Incident> {
    this.ensureInitialized();
    const nowIso = new Date().toISOString();
    const created: Incident = {
      id: `mem-inc-${this.seq++}`,
      ...input,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.incidents.push(created);
    return cloneIncident(created);
  }

  async updateIncidentDetails(id: string, input: UpdateIncidentInput): Promise<Incident | null> {
    this.ensureInitialized();
    const found = this.incidents.find((i) => i.id === id);
    if (!found) return null;
    Object.assign(found, input, { updatedAt: new Date().toISOString() });
    return cloneIncident(found);
  }

  async updateIncidentStatus(
    id: string,
    statusOrPatch: IncidentStatus | UpdateIncidentStatusInput
  ): Promise<Incident | null> {
    this.ensureInitialized();
    const found = this.incidents.find((i) => i.id === id);
    if (!found) return null;
    const patch: UpdateIncidentStatusInput =
      typeof statusOrPatch === 'string' ? { status: statusOrPatch } : statusOrPatch;
    Object.assign(found, patch, { updatedAt: new Date().toISOString() });
    return cloneIncident(found);
  }

  async saveIncidentAnalysis(id: string, analysis: IncidentAnalysis): Promise<Incident | null> {
    this.ensureInitialized();
    const found = this.incidents.find((i) => i.id === id);
    if (!found) return null;
    found.analysis = {
      summary: analysis.summary,
      probableCause: analysis.probableCause,
      recommendations: [...analysis.recommendations],
    };
    found.updatedAt = new Date().toISOString();
    return cloneIncident(found);
  }

  async createRecoveryRecord(record: CreateRecoveryRecordInput): Promise<void> {
    this.ensureInitialized();
    this.recoveryRecords.push({
      ...record,
      approvedAt: new Date().toISOString(),
    });
  }

  async listRecoveryRecords(limit = 50): Promise<SimulatedRecoveryAudit[]> {
    this.ensureInitialized();
    return [...this.recoveryRecords]
      .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
}

export const inMemorySentinelStore = new InMemorySentinelStore();

/**
 * Delegates to MongoDB when connected and seamlessly falls back to the seeded in-memory store
 * when MongoDB is disconnected.
 */
export function createAdaptiveSentinelStore(
  isMongoConnected: () => boolean,
  primary: SentinelStore = mongoSentinelStore,
  fallback: SentinelStore = inMemorySentinelStore
): SentinelStore {
  const active = () => (isMongoConnected() ? primary : fallback);

  return {
    getLatestMetricSnapshot: () => active().getLatestMetricSnapshot(),
    getMetricSnapshotsSince: (since) => active().getMetricSnapshotsSince(since),
    insertMetricSnapshot: (snapshot) => active().insertMetricSnapshot(snapshot),
    countOpenIncidents: () => active().countOpenIncidents(),
    listIncidents: (status, limit) => active().listIncidents(status, limit),
    getIncidentById: (id) => active().getIncidentById(id),
    findOpenIncident: (service, triggerMetric) =>
      active().findOpenIncident(service, triggerMetric),
    createIncident: (input) => active().createIncident(input),
    updateIncidentDetails: (id, input) => active().updateIncidentDetails(id, input),
    updateIncidentStatus: (id, statusOrPatch) => active().updateIncidentStatus(id, statusOrPatch),
    saveIncidentAnalysis: (id, analysis) => active().saveIncidentAnalysis(id, analysis),
    createRecoveryRecord: (record) => active().createRecoveryRecord(record),
    listRecoveryRecords: (limit) => active().listRecoveryRecords(limit),
  };
}
