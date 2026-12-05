import type {
  CustomMetricsInput,
  IncidentSeverity,
  MetricSnapshot,
  Severity,
  TriggerMetric,
} from '../../types';
import { METRIC_THRESHOLDS, TRIGGER_METRICS } from './thresholds';

export interface IncidentCandidate {
  service: string;
  triggerMetric: TriggerMetric;
  severity: IncidentSeverity;
  observedValue: number;
  thresholdValue: number;
  title: string;
  description: string;
}

/**
 * Evaluates a single metric against strict > thresholds.
 * Critical exceeded -> 'critical'; else Warning exceeded -> 'warning'; else 'healthy'.
 */
export function evaluateMetricSeverity(metric: TriggerMetric, value: number): Severity {
  const { warning, critical } = METRIC_THRESHOLDS[metric];
  if (value > critical) {
    return 'critical';
  }
  if (value > warning) {
    return 'warning';
  }
  return 'healthy';
}

/**
 * Computes overall system health across all four monitored trigger metrics.
 */
export function computeOverallHealth(
  snapshot: Pick<MetricSnapshot, TriggerMetric>
): Severity {
  let highest: Severity = 'healthy';

  for (const metric of TRIGGER_METRICS) {
    const sev = evaluateMetricSeverity(metric, snapshot[metric]);
    if (sev === 'critical') {
      return 'critical';
    }
    if (sev === 'warning') {
      highest = 'warning';
    }
  }

  return highest;
}

/**
 * Returns the threshold breached for a non-healthy severity.
 */
export function getBreachedThreshold(
  metric: TriggerMetric,
  severity: IncidentSeverity
): number {
  return METRIC_THRESHOLDS[metric][severity];
}

/**
 * Evaluates a metric snapshot and produces incident candidates for every breached metric.
 */
export function detectIncidentCandidates(snapshot: MetricSnapshot): IncidentCandidate[] {
  const candidates: IncidentCandidate[] = [];

  for (const metric of TRIGGER_METRICS) {
    const observedValue = snapshot[metric];
    const severity = evaluateMetricSeverity(metric, observedValue);

    if (severity === 'healthy') {
      continue;
    }

    const config = METRIC_THRESHOLDS[metric];
    const thresholdValue = getBreachedThreshold(metric, severity);
    const sevLabel = severity === 'critical' ? 'Critical' : 'Warning';

    candidates.push({
      service: snapshot.service,
      triggerMetric: metric,
      severity,
      observedValue,
      thresholdValue,
      title: `${sevLabel}: ${config.label} threshold breached on ${snapshot.service}`,
      description: `Simulated telemetry observed ${config.label} at ${observedValue}${config.unit} (CPU ${snapshot.cpuPercent}%, Memory ${snapshot.memoryPercent}%, Latency ${snapshot.latencyMs}ms, Error Rate ${snapshot.errorRatePercent}%, ${snapshot.requestsPerMinute} RPM), exceeding the ${severity} threshold (> ${thresholdValue}${config.unit}).`,
    });
  }

  return candidates;
}

/**
 * Generates a realistic simulated MetricSnapshot with a specific metric breaching warning or critical,
 * optionally overlaying custom resource consumption values.
 */
export function createDemoAnomalySnapshot(
  metric: TriggerMetric,
  level: IncidentSeverity,
  customMetrics?: CustomMetricsInput,
  service = 'sentinel-demo-service',
  timestamp = new Date().toISOString()
): MetricSnapshot {
  const snapshot: MetricSnapshot = {
    timestamp,
    service,
    cpuPercent: 42.5,
    memoryPercent: 56.2,
    latencyMs: 148,
    errorRatePercent: 0.4,
    requestsPerMinute: 1240,
  };

  switch (metric) {
    case 'cpuPercent':
      snapshot.cpuPercent = level === 'critical' ? 96.4 : 85.8;
      snapshot.latencyMs = level === 'critical' ? 420 : 285;
      snapshot.requestsPerMinute = level === 'critical' ? 2180 : 1690;
      break;
    case 'memoryPercent':
      snapshot.memoryPercent = level === 'critical' ? 96.8 : 87.4;
      snapshot.cpuPercent = level === 'critical' ? 74.2 : 63.5;
      break;
    case 'latencyMs':
      snapshot.latencyMs = level === 'critical' ? 1420 : 685;
      snapshot.requestsPerMinute = level === 'critical' ? 1890 : 1540;
      break;
    case 'errorRatePercent':
      snapshot.errorRatePercent = level === 'critical' ? 11.4 : 4.8;
      snapshot.latencyMs = level === 'critical' ? 460 : 310;
      break;
  }

  if (customMetrics) {
    if (typeof customMetrics.cpuPercent === 'number') {
      snapshot.cpuPercent = customMetrics.cpuPercent;
    }
    if (typeof customMetrics.memoryPercent === 'number') {
      snapshot.memoryPercent = customMetrics.memoryPercent;
    }
    if (typeof customMetrics.latencyMs === 'number') {
      snapshot.latencyMs = customMetrics.latencyMs;
    }
    if (typeof customMetrics.errorRatePercent === 'number') {
      snapshot.errorRatePercent = customMetrics.errorRatePercent;
    }
    if (typeof customMetrics.requestsPerMinute === 'number') {
      snapshot.requestsPerMinute = customMetrics.requestsPerMinute;
    }
  }

  return snapshot;
}
