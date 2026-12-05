import { describe, expect, it } from 'vitest';
import { evaluateMetricSeverity, formatMetricValue } from './formatters';

describe('Frontend Threshold Alignment & Formatting', () => {
  it('matches exact strict > thresholds across all trigger metrics', () => {
    expect(evaluateMetricSeverity('cpuPercent', 80)).toBe('healthy');
    expect(evaluateMetricSeverity('cpuPercent', 80.1)).toBe('warning');
    expect(evaluateMetricSeverity('cpuPercent', 92)).toBe('warning');
    expect(evaluateMetricSeverity('cpuPercent', 92.1)).toBe('critical');

    expect(evaluateMetricSeverity('memoryPercent', 82)).toBe('healthy');
    expect(evaluateMetricSeverity('memoryPercent', 82.5)).toBe('warning');
    expect(evaluateMetricSeverity('memoryPercent', 94)).toBe('warning');
    expect(evaluateMetricSeverity('memoryPercent', 95)).toBe('critical');

    expect(evaluateMetricSeverity('latencyMs', 500)).toBe('healthy');
    expect(evaluateMetricSeverity('latencyMs', 501)).toBe('warning');
    expect(evaluateMetricSeverity('latencyMs', 1000)).toBe('warning');
    expect(evaluateMetricSeverity('latencyMs', 1001)).toBe('critical');

    expect(evaluateMetricSeverity('errorRatePercent', 3)).toBe('healthy');
    expect(evaluateMetricSeverity('errorRatePercent', 3.5)).toBe('warning');
    expect(evaluateMetricSeverity('errorRatePercent', 7)).toBe('warning');
    expect(evaluateMetricSeverity('errorRatePercent', 7.2)).toBe('critical');
  });

  it('formats metric values cleanly with units', () => {
    expect(formatMetricValue('cpuPercent', 85.44)).toBe('85.4%');
    expect(formatMetricValue('latencyMs', 640.4)).toBe('640ms');
  });
});
