import type { TriggerMetric } from '../../types';

export interface MetricThresholdConfig {
  warning: number;
  critical: number;
  unit: string;
  label: string;
}

/**
 * Immutable exact detection thresholds (evaluated with strict > comparisons).
 */
export const METRIC_THRESHOLDS: Readonly<Record<TriggerMetric, MetricThresholdConfig>> = {
  cpuPercent: {
    warning: 80,
    critical: 92,
    unit: '%',
    label: 'CPU Utilization',
  },
  memoryPercent: {
    warning: 82,
    critical: 94,
    unit: '%',
    label: 'Memory Utilization',
  },
  latencyMs: {
    warning: 500,
    critical: 1000,
    unit: 'ms',
    label: 'P95 Request Latency',
  },
  errorRatePercent: {
    warning: 3,
    critical: 7,
    unit: '%',
    label: 'HTTP Error Rate',
  },
};

export const TRIGGER_METRICS: readonly TriggerMetric[] = [
  'cpuPercent',
  'memoryPercent',
  'latencyMs',
  'errorRatePercent',
];
