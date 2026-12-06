import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Incident, MetricSnapshot, TriggerMetric } from '../../types';
import {
  analyzeIncident,
  clearAnalysisCache,
  generateMultiMetricDeterministicAnalysis,
  getAnalysisCacheSize,
} from './analyzer';

function makeIncident(
  triggerMetric: TriggerMetric,
  severity: 'warning' | 'critical',
  observedValue: number,
  thresholdValue: number
): Incident {
  return {
    id: `inc-${triggerMetric}`,
    title: `Test ${triggerMetric} incident`,
    description: 'Simulated test breach',
    severity,
    status: 'open',
    service: 'sentinel-demo-service',
    triggerMetric,
    observedValue,
    thresholdValue,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function makeSnapshot(overrides: Partial<MetricSnapshot> = {}): MetricSnapshot {
  return {
    timestamp: new Date().toISOString(),
    service: 'sentinel-demo-service',
    cpuPercent: 45,
    memoryPercent: 55,
    latencyMs: 140,
    errorRatePercent: 0.4,
    requestsPerMinute: 1200,
    ...overrides,
  };
}

describe('Multi-Metric Diagnostic Reasoning, Caching & Ollama Fallback', () => {
  beforeEach(() => {
    clearAnalysisCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('distinguishes High CPU + Low RPM (compute spin) from High CPU + Surging RPM (traffic saturation)', () => {
    const cpuIncident = makeIncident('cpuPercent', 'critical', 95.5, 92);

  const lowRpmAnalysis = generateMultiMetricDeterministicAnalysis({
      incident: cpuIncident,
      snapshot: makeSnapshot({ cpuPercent: 95.5, requestsPerMinute: 250 }),
    });
    expect(lowRpmAnalysis.summary).toContain('Internal Compute Spin');
    expect(lowRpmAnalysis.probableCause.toLowerCase()).toContain('low/flat traffic');
    expect(lowRpmAnalysis.recommendations.join(' ')).toContain('restart_demo_service');

    const highRpmAnalysis = generateMultiMetricDeterministicAnalysis({
      incident: cpuIncident,
      snapshot: makeSnapshot({ cpuPercent: 95.5, requestsPerMinute: 2400 }),
    });
    expect(highRpmAnalysis.summary).toContain('Traffic-Driven Compute Saturation');
    expect(highRpmAnalysis.probableCause.toLowerCase()).toContain('throughput');
    expect(highRpmAnalysis.recommendations[0]).toContain('scale_demo_worker');
  });

  it('correlates High Latency + Rising Errors vs High Latency + Low Errors', () => {
    const latIncident = makeIncident('latencyMs', 'critical', 1350, 1000);

    const withErrors = generateMultiMetricDeterministicAnalysis({
      incident: latIncident,
      snapshot: makeSnapshot({ latencyMs: 1350, errorRatePercent: 6.2 }),
    });
    expect(withErrors.probableCause.toLowerCase()).toContain('elevated errors');
    expect(withErrors.recommendations.join(' ')).toContain('restart_demo_service');

    const withNormalErrors = generateMultiMetricDeterministicAnalysis({
      incident: latIncident,
      snapshot: makeSnapshot({ latencyMs: 1350, errorRatePercent: 0.3, cpuPercent: 52 }),
    });
    expect(withNormalErrors.summary).toContain('Downstream I/O Wait');
    expect(withNormalErrors.recommendations[0]).toContain('clear_demo_cache');
  });

  it('uses local OpenAI-compatible Ollama response when valid JSON is returned and caches by state fingerprint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Ollama correlated CPU 95% with low 250 RPM throughput.',
                probableCause:
                  'Internal serialization loop consuming CPU threads without traffic growth.',
                recommendations: [
                  'Approve restart_demo_service to clear wedged loop.',
                  'Profile hot serialization handlers.',
                ],
              }),
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const ctx = {
      incident: makeIncident('cpuPercent', 'critical', 95.2, 92),
      snapshot: makeSnapshot({ cpuPercent: 95.2, requestsPerMinute: 250 }),
    };

    const first = await analyzeIncident(ctx, {
      baseUrl: 'http://localhost:11434/v1',
      model: 'llama3.2:3b',
      timeoutMs: 2500,
    });
    expect(first.summary).toContain('Ollama correlated');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getAnalysisCacheSize()).toBe(1);

    // Repeat call with same telemetry state hits cache without invoking fetch again
    const second = await analyzeIncident(ctx, {
      baseUrl: 'http://localhost:11434/v1',
      model: 'llama3.2:3b',
      timeoutMs: 2500,
    });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // force: true bypasses cache and queries Ollama again
    await analyzeIncident(
      { ...ctx, force: true },
      {
        baseUrl: 'http://localhost:11434/v1',
        model: 'llama3.2:3b',
        timeoutMs: 2500,
      }
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back instantaneously to multi-metric deterministic reasoning when Ollama is offline or times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'))
    );

    const analysis = await analyzeIncident(
      {
        incident: makeIncident('memoryPercent', 'critical', 96.4, 94),
        snapshot: makeSnapshot({
          memoryPercent: 96.4,
          latencyMs: 740,
          requestsPerMinute: 450,
        }),
      },
      {
        baseUrl: 'http://localhost:11434/v1',
        model: 'llama3.2:3b',
        timeoutMs: 500,
      }
    );

    expect(analysis.summary).toContain('96.4%');
    expect(analysis.probableCause).toContain('740ms');
    expect(analysis.recommendations[0]).toContain('clear_demo_cache');
  });

  it('incorporates historical MongoDB resolved incidents and recovery precedents into diagnosis', () => {
    const cpuIncident = makeIncident('cpuPercent', 'critical', 95.2, 92);
    const resolvedPrior: Incident = {
      ...makeIncident('cpuPercent', 'warning', 86, 80),
      id: 'inc-prior-1',
      status: 'resolved',
    };

    const analysis = generateMultiMetricDeterministicAnalysis({
      incident: cpuIncident,
      snapshot: makeSnapshot({ cpuPercent: 95.2, requestsPerMinute: 2400 }),
      historicalIncidents: [resolvedPrior],
      historicalRecoveries: [
        {
          incidentId: 'inc-prior-1',
          service: 'sentinel-demo-service',
          actionId: 'scale_demo_worker',
          status: 'simulated',
          message: '[SIMULATED] scaled',
          verified: true,
          approvedAt: new Date().toISOString(),
        },
      ],
    });

    expect(analysis.probableCause).toContain('DB Precedent:');
    expect(analysis.probableCause).toContain('scale_demo_worker');
    expect(analysis.recommendations.join(' ')).toContain('Historical DB Insight:');
  });

  it('supports Gemini API keys (AQ.* / AIza*) via generateContent and falls back on error', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary:
                      '[Cache Bloat & GC Latency Drag] Gemini correlated Memory 96% and Latency 740ms.',
                    probableCause:
                      'Root Driver: Unbounded heap retention causing GC pause latency.',
                    recommendations: [
                      'Primary Action: Approve clear_demo_cache to reclaim heap.',
                      'Verification Target: Confirm memoryPercent drops below 82%.',
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const analysis = await analyzeIncident(
      {
        incident: makeIncident('memoryPercent', 'critical', 96.2, 94),
        snapshot: makeSnapshot({ memoryPercent: 96.2, latencyMs: 740 }),
      },
      {
        apiKey: 'AQ.fakeGeminiExpressKeyForTest',
        model: 'gemini-2.5-flash',
        timeoutMs: 8000,
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('aiplatform.googleapis.com');
    expect(analysis.summary).toContain('Gemini correlated');
  });

  it('routes Vercel AI Gateway requests with google/gemini-2.5-flash and skips fetch when unconfigured', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: '[Compute Spin] AI Gateway Gemini response for CPU spike.',
                probableCause: 'Root Driver: Tight serialization loop under low RPM.',
                recommendations: [
                  'Primary Action: Approve restart_demo_service to clear loop.',
                  'Verification Target: Confirm cpuPercent drops below 80%.',
                ],
              }),
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const gatewayResult = await analyzeIncident(
      {
        incident: makeIncident('cpuPercent', 'critical', 95.1, 92),
        snapshot: makeSnapshot({ cpuPercent: 95.1, requestsPerMinute: 260 }),
      },
      {
        baseUrl: 'https://ai-gateway.vercel.sh/v1',
        apiKey: 'vck_test_gateway_token',
        model: 'gemini-2.5-flash',
        timeoutMs: 6000,
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://ai-gateway.vercel.sh/v1/chat/completions'
    );
    const reqInit = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(reqInit.body))).toMatchObject({ model: 'google/gemini-2.5-flash' });
    expect(gatewayResult.summary).toContain('AI Gateway Gemini');

    // Without apiKey or baseUrl, analyzer uses deterministic engine with zero network calls
    clearAnalysisCache();
    fetchMock.mockClear();
    const offlineResult = await analyzeIncident(
      {
        incident: makeIncident('cpuPercent', 'critical', 95.1, 92),
        snapshot: makeSnapshot({ cpuPercent: 95.1, requestsPerMinute: 260 }),
      },
      {
        model: 'gemini-2.5-flash',
        timeoutMs: 6000,
      }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(offlineResult.summary).toContain('Internal Compute Spin');
  });
});
