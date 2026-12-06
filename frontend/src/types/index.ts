export type Severity = 'healthy' | 'warning' | 'critical';
export type IncidentSeverity = 'warning' | 'critical';
export type IncidentStatus = 'open' | 'investigating' | 'resolved';
export type TriggerMetric = 'cpuPercent' | 'memoryPercent' | 'latencyMs' | 'errorRatePercent';
export type RecoveryActionId = 'clear_demo_cache' | 'scale_demo_worker' | 'restart_demo_service';

export interface MetricSnapshot {
  timestamp: string; // ISO date string
  service: string;   // default: 'sentinel-demo-service'
  cpuPercent: number;        // 0–100
  memoryPercent: number;     // 0–100
  latencyMs: number;         // >= 0
  errorRatePercent: number;  // 0–100
  requestsPerMinute: number; // >= 0
}

export interface IncidentAnalysis {
  summary: string;
  probableCause: string;
  recommendations: string[];
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  service: string;
  triggerMetric: TriggerMetric;
  observedValue: number;
  thresholdValue: number;
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
  analysis?: IncidentAnalysis;
}

export type MetricRange = '1h' | '6h' | '24h';

export type CustomMetricsInput = Partial<
  Pick<
    MetricSnapshot,
    'cpuPercent' | 'memoryPercent' | 'latencyMs' | 'errorRatePercent' | 'requestsPerMinute'
  >
>;

export type StorageMode = 'mongodb' | 'memory-fallback';

export interface HealthData {
  status: 'ok';
  database: 'connected' | 'disconnected';
  storageMode?: StorageMode;
}

export interface DashboardData {
  currentMetrics: MetricSnapshot;
  overallStatus: Severity;
  openIncidents: number;
  recentIncidents: Incident[];
}

export interface SimulatedRecoveryReceipt {
  actionId: RecoveryActionId;
  status: 'simulated';
  message: string;
  verified: true;
}

export interface DemoAnomalyResult {
  incident: Incident;
  currentMetrics: MetricSnapshot;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
  };
}
