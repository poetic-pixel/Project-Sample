import type { RecoveryActionId, Severity, TriggerMetric } from '../types';

export interface MetricMeta {
  key: TriggerMetric;
  label: string;
  shortLabel: string;
  unit: string;
  warning: number;
  critical: number;
}

export const METRIC_META: Record<TriggerMetric, MetricMeta> = {
  cpuPercent: {
    key: 'cpuPercent',
    label: 'CPU Utilization',
    shortLabel: 'CPU',
    unit: '%',
    warning: 80,
    critical: 92,
  },
  memoryPercent: {
    key: 'memoryPercent',
    label: 'Memory Utilization',
    shortLabel: 'Memory',
    unit: '%',
    warning: 82,
    critical: 94,
  },
  latencyMs: {
    key: 'latencyMs',
    label: 'P95 Request Latency',
    shortLabel: 'Latency',
    unit: 'ms',
    warning: 500,
    critical: 1000,
  },
  errorRatePercent: {
    key: 'errorRatePercent',
    label: 'HTTP Error Rate',
    shortLabel: 'Error Rate',
    unit: '%',
    warning: 3,
    critical: 7,
  },
};

export interface SimulatedActionOption {
  actionId: RecoveryActionId;
  title: string;
  description: string;
  safetyNote: string;
}

export const SIMULATED_RECOVERY_ACTIONS: SimulatedActionOption[] = [
  {
    actionId: 'clear_demo_cache',
    title: 'Clear Demo Cache',
    description:
      'Simulates flushing stale in-memory cache buffers to relieve heap and tail-latency pressure.',
    safetyNote: 'SIMULATED ACTION — no live cache or host state is touched.',
  },
  {
    actionId: 'scale_demo_worker',
    title: 'Scale Demo Worker',
    description:
      'Simulates adding a horizontal demo worker replica to distribute CPU and request queue load.',
    safetyNote: 'SIMULATED ACTION — no real containers or cloud autoscalers are modified.',
  },
  {
    actionId: 'restart_demo_service',
    title: 'Restart Demo Service',
    description:
      'Simulates a graceful rolling recycle of the demo service process and connection pools.',
    safetyNote: 'SIMULATED ACTION — no OS process or production workload is restarted.',
  },
];

export function evaluateMetricSeverity(metric: TriggerMetric, value: number): Severity {
  const { warning, critical } = METRIC_META[metric];
  if (value > critical) return 'critical';
  if (value > warning) return 'warning';
  return 'healthy';
}

export function formatMetricValue(metric: TriggerMetric, value: number): string {
  const meta = METRIC_META[metric];
  const rounded = metric === 'latencyMs' ? Math.round(value) : Number(value.toFixed(1));
  return `${rounded}${meta.unit}`;
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
