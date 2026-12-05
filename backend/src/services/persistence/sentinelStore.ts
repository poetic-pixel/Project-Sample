import type {
  Incident,
  IncidentAnalysis,
  IncidentSeverity,
  IncidentStatus,
  MetricSnapshot,
  RecoveryActionId,
  TriggerMetric,
} from '../../types';

export interface CreateIncidentInput {
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  service: string;
  triggerMetric: TriggerMetric;
  observedValue: number;
  thresholdValue: number;
}

export interface UpdateIncidentInput {
  title: string;
  description: string;
  severity: IncidentSeverity;
  observedValue: number;
  thresholdValue: number;
}

export interface UpdateIncidentStatusInput {
  status: IncidentStatus;
  severity?: IncidentSeverity;
  observedValue?: number;
  thresholdValue?: number;
  title?: string;
  description?: string;
}

export interface CreateRecoveryRecordInput {
  incidentId: string;
  service: string;
  actionId: RecoveryActionId;
  status: 'simulated';
  message: string;
  verified: true;
}

export interface SimulatedRecoveryAudit {
  incidentId: string;
  service: string;
  actionId: RecoveryActionId;
  status: 'simulated';
  message: string;
  verified: boolean;
  approvedAt: string;
}

export interface SentinelStore {
  getLatestMetricSnapshot(): Promise<MetricSnapshot | null>;
  getMetricSnapshotsSince(since: Date): Promise<MetricSnapshot[]>;
  insertMetricSnapshot(snapshot: MetricSnapshot): Promise<MetricSnapshot>;
  countOpenIncidents(): Promise<number>;
  listIncidents(status?: IncidentStatus, limit?: number): Promise<Incident[]>;
  getIncidentById(id: string): Promise<Incident | null>;
  findOpenIncident(service: string, triggerMetric: TriggerMetric): Promise<Incident | null>;
  createIncident(input: CreateIncidentInput): Promise<Incident>;
  updateIncidentDetails(id: string, input: UpdateIncidentInput): Promise<Incident | null>;
  updateIncidentStatus(
    id: string,
    statusOrPatch: IncidentStatus | UpdateIncidentStatusInput
  ): Promise<Incident | null>;
  saveIncidentAnalysis(id: string, analysis: IncidentAnalysis): Promise<Incident | null>;
  createRecoveryRecord(record: CreateRecoveryRecordInput): Promise<void>;
  listRecoveryRecords(limit?: number): Promise<SimulatedRecoveryAudit[]>;
}
