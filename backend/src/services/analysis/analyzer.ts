import { z } from 'zod';
import type {
  Incident,
  IncidentAnalysis,
  MetricSnapshot,
  RecoveryActionId,
  TriggerMetric,
} from '../../types';
import { computeOverallHealth, evaluateMetricSeverity } from '../detection/detector';
import { METRIC_THRESHOLDS, TRIGGER_METRICS } from '../detection/thresholds';
import type { SimulatedRecoveryAudit } from '../persistence/sentinelStore';

const analysisResponseSchema = z.object({
  summary: z.string().min(10),
  probableCause: z.string().min(10),
  recommendations: z.array(z.string().min(5)).min(2).max(6),
});

export interface AnalyzerConfig {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
  bypassCache?: boolean;
}

export type TrendDirection = 'rising' | 'falling' | 'stable';

export interface TelemetryTrends {
  sampleCount: number;
  cpuDelta: number;
  memoryDelta: number;
  latencyDeltaMs: number;
  errorRateDelta: number;
  rpmDelta: number;
  cpuTrend: TrendDirection;
  memoryTrend: TrendDirection;
  latencyTrend: TrendDirection;
  errorRateTrend: TrendDirection;
  rpmTrend: TrendDirection;
}

export interface LearnedBaseline {
  sampleCount: number;
  cpuPercent: number;
  memoryPercent: number;
  latencyMs: number;
  errorRatePercent: number;
  requestsPerMinute: number;
}

export interface HistoricalPrecedent {
  priorResolvedCount: number;
  topActionId: RecoveryActionId | null;
  topActionCount: number;
}

export interface MultiMetricAnalysisContext {
  incident: Incident;
  snapshot?: MetricSnapshot | null;
  recentSnapshots?: MetricSnapshot[];
  historicalIncidents?: Incident[];
  historicalRecoveries?: SimulatedRecoveryAudit[];
  force?: boolean;
}

const analysisCache = new Map<string, IncidentAnalysis>();

export function clearAnalysisCache(): void {
  analysisCache.clear();
}

export function getAnalysisCacheSize(): number {
  return analysisCache.size;
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Produces a deterministic fingerprint across incident state, rounded resource consumption,
 * and learned precedent count so repeated analyses stay cached while new DB training updates it.
 */
export function buildAnalysisCacheKey(
  incident: Pick<Incident, 'id' | 'severity' | 'triggerMetric' | 'observedValue'>,
  snapshot?: MetricSnapshot | null,
  precedentCount = 0
): string {
  if (!snapshot) {
    return `${incident.id}|${incident.severity}|${incident.triggerMetric}|obs:${roundToOneDecimal(incident.observedValue)}|hist:${precedentCount}`;
  }

  return [
    incident.id,
    incident.severity,
    incident.triggerMetric,
    `obs:${roundToOneDecimal(incident.observedValue)}`,
    `cpu:${Math.round(snapshot.cpuPercent)}`,
    `mem:${Math.round(snapshot.memoryPercent)}`,
    `lat:${Math.round(snapshot.latencyMs)}`,
    `err:${roundToOneDecimal(snapshot.errorRatePercent)}`,
    `rpm:${Math.round(snapshot.requestsPerMinute / 10) * 10}`,
    `hist:${precedentCount}`,
  ].join('|');
}

function classifyTrend(delta: number, threshold: number): TrendDirection {
  if (delta >= threshold) return 'rising';
  if (delta <= -threshold) return 'falling';
  return 'stable';
}

export function computeLearnedBaseline(recentSnapshots: MetricSnapshot[] = []): LearnedBaseline {
  const healthyPoints = recentSnapshots.filter((s) => computeOverallHealth(s) === 'healthy');
  const source = healthyPoints.length > 0 ? healthyPoints : recentSnapshots;

  if (source.length === 0) {
    return {
      sampleCount: 0,
      cpuPercent: 42,
      memoryPercent: 56,
      latencyMs: 145,
      errorRatePercent: 0.4,
      requestsPerMinute: 1200,
    };
  }

  const avg = (picker: (s: MetricSnapshot) => number) =>
    source.reduce((acc, item) => acc + picker(item), 0) / source.length;

  return {
    sampleCount: source.length,
    cpuPercent: roundToOneDecimal(avg((s) => s.cpuPercent)),
    memoryPercent: roundToOneDecimal(avg((s) => s.memoryPercent)),
    latencyMs: Math.round(avg((s) => s.latencyMs)),
    errorRatePercent: roundToOneDecimal(avg((s) => s.errorRatePercent)),
    requestsPerMinute: Math.round(avg((s) => s.requestsPerMinute)),
  };
}

export function computeHistoricalPrecedent(
  incident: Pick<Incident, 'id' | 'service' | 'triggerMetric'>,
  historicalIncidents: Incident[] = [],
  historicalRecoveries: SimulatedRecoveryAudit[] = []
): HistoricalPrecedent {
  const matchingResolved = historicalIncidents.filter(
    (other) =>
      other.id !== incident.id &&
      other.service === incident.service &&
      other.triggerMetric === incident.triggerMetric &&
      other.status === 'resolved'
  );

  if (matchingResolved.length === 0) {
    return {
      priorResolvedCount: 0,
      topActionId: null,
      topActionCount: 0,
    };
  }

  const resolvedIds = new Set(matchingResolved.map((i) => i.id));
  const counts = new Map<RecoveryActionId, number>();

  for (const rec of historicalRecoveries) {
    if (resolvedIds.has(rec.incidentId) && rec.verified) {
      counts.set(rec.actionId, (counts.get(rec.actionId) ?? 0) + 1);
    }
  }

  let topActionId: RecoveryActionId | null = null;
  let topActionCount = 0;

  for (const [actionId, count] of counts.entries()) {
    if (count > topActionCount) {
      topActionId = actionId;
      topActionCount = count;
    }
  }

  return {
    priorResolvedCount: matchingResolved.length,
    topActionId,
    topActionCount,
  };
}

export function computeTelemetryTrends(
  current: MetricSnapshot,
  recentSnapshots: MetricSnapshot[] = []
): TelemetryTrends {
  const ordered = [...recentSnapshots].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const prior = ordered.filter((p) => p.timestamp < current.timestamp).slice(-12);

  if (prior.length === 0) {
    return {
      sampleCount: 1,
      cpuDelta: 0,
      memoryDelta: 0,
      latencyDeltaMs: 0,
      errorRateDelta: 0,
      rpmDelta: 0,
      cpuTrend: 'stable',
      memoryTrend: 'stable',
      latencyTrend: 'stable',
      errorRateTrend: 'stable',
      rpmTrend: 'stable',
    };
  }

  const avg = (picker: (s: MetricSnapshot) => number) =>
    prior.reduce((acc, item) => acc + picker(item), 0) / prior.length;

  const cpuDelta = roundToOneDecimal(current.cpuPercent - avg((s) => s.cpuPercent));
  const memoryDelta = roundToOneDecimal(current.memoryPercent - avg((s) => s.memoryPercent));
  const latencyDeltaMs = Math.round(current.latencyMs - avg((s) => s.latencyMs));
  const errorRateDelta = roundToOneDecimal(
    current.errorRatePercent - avg((s) => s.errorRatePercent)
  );
  const rpmDelta = Math.round(current.requestsPerMinute - avg((s) => s.requestsPerMinute));

  return {
    sampleCount: prior.length + 1,
    cpuDelta,
    memoryDelta,
    latencyDeltaMs,
    errorRateDelta,
    rpmDelta,
    cpuTrend: classifyTrend(cpuDelta, 8),
    memoryTrend: classifyTrend(memoryDelta, 6),
    latencyTrend: classifyTrend(latencyDeltaMs, 80),
    errorRateTrend: classifyTrend(errorRateDelta, 1.0),
    rpmTrend: classifyTrend(rpmDelta, 200),
  };
}

function synthesizeSnapshotFromIncident(incident: Incident): MetricSnapshot {
  const baseline: MetricSnapshot = {
    timestamp: incident.updatedAt,
    service: incident.service,
    cpuPercent: 42,
    memoryPercent: 56,
    latencyMs: 145,
    errorRatePercent: 0.4,
    requestsPerMinute: 1200,
  };
  baseline[incident.triggerMetric] = incident.observedValue;
  return baseline;
}

function formatSignedDelta(delta: number, unit: string): string {
  const prefix = delta > 0 ? '+' : '';
  return `${prefix}${delta}${unit}`;
}

/**
 * Multi-metric heuristic diagnostic reasoning engine ("Why" & "Rectification").
 * Produces clear, scannable summaries, root-driver explanations, DB precedents, and trade-offs.
 */
export function generateMultiMetricDeterministicAnalysis(
  ctx: MultiMetricAnalysisContext
): IncidentAnalysis {
  const {
    incident,
    recentSnapshots = [],
    historicalIncidents = [],
    historicalRecoveries = [],
  } = ctx;
  const snapshot = ctx.snapshot ?? synthesizeSnapshotFromIncident(incident);
  const trends = computeTelemetryTrends(snapshot, recentSnapshots);
  const learnedBaseline = computeLearnedBaseline(recentSnapshots);
  const precedent = computeHistoricalPrecedent(
    incident,
    historicalIncidents,
    historicalRecoveries
  );
  const meta = METRIC_THRESHOLDS[incident.triggerMetric];

  const breached = TRIGGER_METRICS.filter(
    (m) => evaluateMetricSeverity(m, snapshot[m]) !== 'healthy'
  );
  const lowRpm = snapshot.requestsPerMinute < 800 && trends.rpmTrend !== 'rising';
  const highOrSurgingRpm =
    snapshot.requestsPerMinute >= 1500 || trends.rpmTrend === 'rising';
  const highMemory = snapshot.memoryPercent > 82;
  const highLatency = snapshot.latencyMs > 500;
  const highErrors = snapshot.errorRatePercent > 3;
  const highCpu = snapshot.cpuPercent > 80;

  let patternTag = 'Single-Metric Threshold Breach';
  let summaryImpact = '';
  let probableCause = '';
  let recommendations: string[] = [];

  const handlers: Record<TriggerMetric, () => void> = {
    cpuPercent: () => {
      if (highMemory && highLatency) {
        patternTag = 'Memory Pressure & GC CPU Thrash';
        summaryImpact = `Memory (${snapshot.memoryPercent}%) and Latency (${snapshot.latencyMs}ms) spiked together alongside CPU.`;
        probableCause = `Root Driver: CPU saturation (${snapshot.cpuPercent}% vs ~${learnedBaseline.cpuPercent}% learned baseline) is occurring together with high memory (${snapshot.memoryPercent}%) and ${snapshot.latencyMs}ms latency, pointing to garbage-collection thrashing or memory-starved request threads. Context: Adding replicas alone does not stop GC churn inside bloated workers.`;
        recommendations = [
          'Primary Action: Approve simulated clear_demo_cache first to release retained heap buffers and stop GC CPU thrash.',
          'Verification Target: Confirm memoryPercent drops below 82% and cpuPercent returns under 80% within 2 telemetry intervals.',
          'Trade-off Guard: Expect a brief cache-warmup CPU blip right after clearing; only run scale_demo_worker if CPU stays >80% afterward.',
        ];
      } else if (lowRpm) {
        patternTag = 'Internal Compute Spin (Low Traffic)';
        summaryImpact = `Traffic stayed low (${snapshot.requestsPerMinute} RPM, ${formatSignedDelta(trends.rpmDelta, ' RPM')}), ruling out an ingress flood.`;
        probableCause = `Root Driver: CPU climbed to ${snapshot.cpuPercent}% despite low/flat traffic (${snapshot.requestsPerMinute} RPM vs ~${learnedBaseline.requestsPerMinute} RPM baseline), indicating an internal compute bottleneck such as a tight serialization loop, background job, or wedged worker thread. Ruled Out: Horizontal traffic overload is unlikely because request volume is low.`;
        recommendations = [
          'Primary Action: Approve simulated restart_demo_service to recycle wedged worker execution contexts and break runaway compute loops.',
          'Verification Target: Confirm cpuPercent falls back toward the ~' + learnedBaseline.cpuPercent + '% baseline without impacting active throughput.',
          'Trade-off Guard: Avoid scale_demo_worker here—adding extra replicas yields little relief when per-request loops spin under low traffic.',
        ];
      } else if (highOrSurgingRpm) {
        patternTag = 'Traffic-Driven Compute Saturation';
        summaryImpact = `Throughput surged to ${snapshot.requestsPerMinute} RPM (${formatSignedDelta(trends.rpmDelta, ' RPM')}), saturating worker vCPUs.`;
        probableCause = `Root Driver: CPU utilization (${snapshot.cpuPercent}%) scaled directly with elevated request throughput (${snapshot.requestsPerMinute} RPM vs ~${learnedBaseline.requestsPerMinute} RPM baseline), showing genuine concurrency saturation across worker threads. Context: Error rate (${snapshot.errorRatePercent}%) remains contained, meaning workers are busy rather than failing.`;
        recommendations = [
          'Primary Action: Approve simulated scale_demo_worker to expand parallel worker capacity and absorb ingress concurrency.',
          'Verification Target: Confirm cpuPercent drops below 80% and latencyMs stays under 500ms while sustaining >1500 RPM.',
          'Trade-off Guard: Watch downstream database connection pools after scaling out so higher concurrency does not trigger latency spikes.',
        ];
      } else {
        patternTag = 'Worker CPU Contention';
        summaryImpact = `Traffic (${snapshot.requestsPerMinute} RPM) and Memory (${snapshot.memoryPercent}%) remain moderate while CPU breached >${incident.thresholdValue}%.`;
        probableCause = `Root Driver: CPU utilization reached ${snapshot.cpuPercent}% (vs ~${learnedBaseline.cpuPercent}% learned baseline) at normal traffic (${snapshot.requestsPerMinute} RPM), suggesting increased per-request serialization or middleware overhead.`;
        recommendations = [
          'Primary Action: Approve simulated scale_demo_worker to restore CPU scheduling headroom while auditing recent route changes.',
          'Verification Target: Confirm cpuPercent settles under 80% and latencyMs remains near ~' + learnedBaseline.latencyMs + 'ms.',
          'Trade-off Guard: Keep clear_demo_cache in reserve unless memoryPercent climbs above 82%, avoiding unnecessary cache misses.',
        ];
      }
    },

    memoryPercent: () => {
      if (highLatency || trends.latencyTrend === 'rising' || snapshot.latencyMs > learnedBaseline.latencyMs + 80) {
        patternTag = 'Cache Bloat & GC Latency Drag';
        summaryImpact = `Latency rose to ${snapshot.latencyMs}ms (${formatSignedDelta(trends.latencyDeltaMs, 'ms')}) while CPU (${snapshot.cpuPercent}%) and Errors (${snapshot.errorRatePercent}%) stayed healthy.`;
        probableCause = `Root Driver: Memory reached ${snapshot.memoryPercent}% (vs ~${learnedBaseline.memoryPercent}% learned baseline) alongside rising tail latency (${snapshot.latencyMs}ms vs ~${learnedBaseline.latencyMs}ms baseline), showing in-memory cache/buffer bloat causing garbage-collection pauses. Ruled Out: Traffic overload is ruled out because throughput (${snapshot.requestsPerMinute} RPM) is steady.`;
        recommendations = [
          'Primary Action: Approve simulated clear_demo_cache to evict stale in-memory buffers and restore heap headroom.',
          'Verification Target: Confirm memoryPercent drops below 82% and latencyMs returns toward ~' + learnedBaseline.latencyMs + 'ms.',
          'Trade-off Guard: Clearing cache triggers a brief origin read burst; monitor latencyMs and errorRatePercent while caches rewarm.',
        ];
      } else if (lowRpm) {
        patternTag = 'Low-Traffic Memory Retention Leak';
        summaryImpact = `Memory climbed despite quiet traffic (${snapshot.requestsPerMinute} RPM), pointing to retained allocations.`;
        probableCause = `Root Driver: Memory reached ${snapshot.memoryPercent}% (vs ~${learnedBaseline.memoryPercent}% baseline) while request traffic stayed low (${snapshot.requestsPerMinute} RPM), indicating uncollected object retention or unclosed buffers rather than user load.`;
        recommendations = [
          'Primary Action: Approve simulated clear_demo_cache first to flush retained cache structures and check if heap pressure eases.',
          'Verification Target: Confirm memoryPercent drops below 82%; if it stays >94%, follow up with simulated restart_demo_service.',
          'Trade-off Guard: Avoid scale_demo_worker for memory leaks—new replicas will accumulate the same retention leak over time.',
        ];
      } else {
        patternTag = 'Active Heap & Cache Expansion';
        summaryImpact = `Memory reached ${snapshot.memoryPercent}% under ${snapshot.requestsPerMinute} RPM traffic.`;
        probableCause = `Root Driver: High memory consumption (${snapshot.memoryPercent}% vs ~${learnedBaseline.memoryPercent}% baseline) alongside ${snapshot.requestsPerMinute} RPM shows per-request cache allocations outpacing garbage collection.`;
        recommendations = [
          'Primary Action: Approve simulated clear_demo_cache to reclaim transient cache memory immediately.',
          'Verification Target: Confirm memoryPercent normalizes below 82% without elevating errorRatePercent.',
          'Trade-off Guard: If high RPM keeps memory >82% after clearing cache, pair with scale_demo_worker to split per-worker heap load.',
        ];
      }
    },

    latencyMs: () => {
      if (highErrors || trends.errorRateTrend === 'rising') {
        patternTag = 'Downstream Queue & Timeout Cascade';
        summaryImpact = `Latency (${snapshot.latencyMs}ms) and Error Rate (${snapshot.errorRatePercent}%) rose together, signaling stalled upstream calls.`;
        probableCause = `Root Driver: P95 latency (${snapshot.latencyMs}ms vs ~${learnedBaseline.latencyMs}ms baseline) paired with elevated errors (${snapshot.errorRatePercent}%) indicates exhausted downstream connection pools and timeout cascades queuing incoming work.`;
        recommendations = [
          'Primary Action: Approve simulated restart_demo_service to drain wedged connection pools and recycle stalled upstream clients.',
          'Verification Target: Confirm latencyMs falls under 500ms and errorRatePercent drops below 3% (baseline ~' + learnedBaseline.errorRatePercent + '%).',
          'Trade-off Guard: Avoid scale_demo_worker first when errors are rising—extra replicas can amplify retry storms against an overloaded database.',
        ];
      } else if (highCpu) {
        patternTag = 'CPU-Bound Request Queuing';
        summaryImpact = `Latency (${snapshot.latencyMs}ms) tracks high CPU (${snapshot.cpuPercent}%) with low errors (${snapshot.errorRatePercent}%).`;
        probableCause = `Root Driver: Requests are queuing behind saturated CPU threads (${snapshot.cpuPercent}% CPU at ${snapshot.requestsPerMinute} RPM) rather than failing upstream, keeping error rate low (${snapshot.errorRatePercent}%).`;
        recommendations = [
          'Primary Action: Approve simulated scale_demo_worker to add parallel execution slots and drain the request queue.',
          'Verification Target: Confirm latencyMs returns under 500ms and cpuPercent drops below 80%.',
          'Trade-off Guard: Monitor memoryPercent after adding workers to ensure heap usage stays below 82%.',
        ];
      } else {
        patternTag = 'Downstream I/O Wait / Cache Miss Stall';
        summaryImpact = `Latency jumped to ${snapshot.latencyMs}ms while CPU (${snapshot.cpuPercent}%) and Errors (${snapshot.errorRatePercent}%) stayed contained.`;
        probableCause = `Root Driver: Tail latency spiked to ${snapshot.latencyMs}ms (vs ~${learnedBaseline.latencyMs}ms baseline) without CPU saturation (${snapshot.cpuPercent}%) or widespread 5xx failures (${snapshot.errorRatePercent}%), pointing to slow origin I/O, lock contention, or cache misses.`;
        recommendations = [
          'Primary Action: Approve simulated clear_demo_cache if fragmented cache keys are forcing slow fallback reads, then audit slow queries.',
          'Verification Target: Confirm latencyMs returns toward ~' + learnedBaseline.latencyMs + 'ms with errorRatePercent staying <3%.',
          'Trade-off Guard: Cache invalidation temporarily raises origin database read volume; avoid simultaneous service restarts unless connections hang.',
        ];
      }
    },

    errorRatePercent: () => {
      if (highLatency) {
        patternTag = 'Timeout-Induced 5xx Failures';
        summaryImpact = `Error rate (${snapshot.errorRatePercent}%) escalated alongside ${snapshot.latencyMs}ms latency.`;
        probableCause = `Root Driver: Elevated failures (${snapshot.errorRatePercent}% vs ~${learnedBaseline.errorRatePercent}% baseline) co-occur with ${snapshot.latencyMs}ms latency, showing requests are timing out after downstream queuing.`;
        recommendations = [
          'Primary Action: Approve simulated restart_demo_service to reset degraded connection pools and recover clean dependency handshakes.',
          'Verification Target: Confirm errorRatePercent drops below 3% and latencyMs stabilizes under 500ms.',
          'Trade-off Guard: Do not scale workers blindly until timeout cascades clear, or failed retry traffic will multiply.',
        ];
      } else if (highMemory) {
        patternTag = 'Memory-Pressure Request Failures';
        summaryImpact = `Error rate (${snapshot.errorRatePercent}%) spiked under ${snapshot.memoryPercent}% memory pressure.`;
        probableCause = `Root Driver: HTTP errors (${snapshot.errorRatePercent}%) alongside high memory (${snapshot.memoryPercent}%) indicate handler allocation failures or request drops near container memory limits.`;
        recommendations = [
          'Primary Action: Approve simulated clear_demo_cache immediately to free heap headroom, then restart_demo_service if errors stay >3%.',
          'Verification Target: Confirm memoryPercent drops below 82% and errorRatePercent returns toward ~' + learnedBaseline.errorRatePercent + '%.',
          'Trade-off Guard: Brief post-flush cache latency is preferable to continued 5xx request failures.',
        ];
      } else if (!highCpu && !highMemory && !highLatency) {
        patternTag = 'Fast-Failing Upstream / Config Rejections';
        summaryImpact = `CPU (${snapshot.cpuPercent}%), Memory (${snapshot.memoryPercent}%), and Latency (${snapshot.latencyMs}ms) are all healthy, ruling out capacity exhaustion.`;
        probableCause = `Root Driver: Error rate jumped to ${snapshot.errorRatePercent}% (vs ~${learnedBaseline.errorRatePercent}% baseline) while CPU, Memory, and Latency all remained healthy—a classic signature of fast-failing upstream rejections, credential/config drift, or payload validation errors. Ruled Out: Resource starvation is not the cause.`;
        recommendations = [
          'Primary Action: Inspect structured error logs for failing status codes/endpoints before changing capacity; approve simulated restart_demo_service only if stale in-memory config or auth state is suspected.',
          'Verification Target: Confirm errorRatePercent returns below 3% across consecutive telemetry snapshots.',
          'Trade-off Guard: Avoid scale_demo_worker—adding more replicas does not fix deterministic upstream rejections and increases blast radius.',
        ];
      } else {
        patternTag = 'Overload Error Shedding';
        summaryImpact = `Errors (${snapshot.errorRatePercent}%) rose alongside high CPU (${snapshot.cpuPercent}%) at ${snapshot.requestsPerMinute} RPM.`;
        probableCause = `Root Driver: Request failures (${snapshot.errorRatePercent}%) are occurring under saturated CPU (${snapshot.cpuPercent}%) and ${snapshot.requestsPerMinute} RPM traffic.`;
        recommendations = [
          'Primary Action: Approve simulated scale_demo_worker to relieve worker saturation, or restart_demo_service if workers remain wedged.',
          'Verification Target: Confirm errorRatePercent falls below 3% and cpuPercent drops under 80%.',
          'Trade-off Guard: Verify downstream dependencies can support restored throughput after scale-out.',
        ];
      }
    },
  };

  handlers[incident.triggerMetric]();

  const dbPrecedentNote =
    precedent.priorResolvedCount > 0
      ? precedent.topActionId
        ? `DB Precedent: ${precedent.priorResolvedCount} prior resolved ${incident.triggerMetric} incident(s) on ${incident.service} were verified after ${precedent.topActionId} (${precedent.topActionCount} run${precedent.topActionCount === 1 ? '' : 's'}).`
        : `DB Precedent: ${precedent.priorResolvedCount} prior resolved ${incident.triggerMetric} incident(s) recorded for ${incident.service}.`
      : '';

  if (dbPrecedentNote) {
    probableCause = `${probableCause} ${dbPrecedentNote}`;
    if (precedent.topActionId) {
      recommendations.push(
        `Historical DB Insight: MongoDB precedent links ${precedent.topActionId} with past resolution of ${incident.triggerMetric} anomalies on ${incident.service}.`
      );
    }
  }

  const compoundSuffix =
    breached.length >= 2 ? ` Co-breached metrics: ${breached.join(', ')}.` : '';

  const summary = `[${patternTag}] ${incident.severity.toUpperCase()} ${meta.label} (${incident.observedValue}${meta.unit} vs >${incident.thresholdValue}${meta.unit} threshold, 24h baseline ~${learnedBaseline[incident.triggerMetric]}${meta.unit}). ${summaryImpact}${compoundSuffix}`;

  return {
    summary,
    probableCause,
    recommendations,
  };
}

function buildMultiMetricPrompt(
  incident: Incident,
  snapshot: MetricSnapshot,
  trends: TelemetryTrends,
  baseline: LearnedBaseline,
  precedent: HistoricalPrecedent
): string {
  return [
    'You are an expert SRE diagnostic engine in Project Sentinel (strictly simulated environment).',
    'Write crisp, scannable, non-verbose JSON output matching {"summary": string, "probableCause": string, "recommendations": string[]}.',
    'Inspect the FULL resource snapshot, 24h learned MongoDB baseline, recent telemetry trends, and past resolved DB precedents.',
    'Explain WHY the issue is happening (including what is ruled out) and prescribe 3 clear recommendations prefixed with "Primary Action:", "Verification Target:", and "Trade-off Guard:" using only allowlisted simulated actions (clear_demo_cache, scale_demo_worker, restart_demo_service).',
    `Incident: id=${incident.id}, service=${incident.service}, severity=${incident.severity}, triggerMetric=${incident.triggerMetric}, observed=${incident.observedValue}, threshold=${incident.thresholdValue}`,
    `Full Snapshot: cpuPercent=${snapshot.cpuPercent}%, memoryPercent=${snapshot.memoryPercent}%, latencyMs=${snapshot.latencyMs}ms, errorRatePercent=${snapshot.errorRatePercent}%, requestsPerMinute=${snapshot.requestsPerMinute}`,
    `Learned 24h Baseline (${baseline.sampleCount} healthy samples): cpu=${baseline.cpuPercent}%, memory=${baseline.memoryPercent}%, latency=${baseline.latencyMs}ms, errorRate=${baseline.errorRatePercent}%, rpm=${baseline.requestsPerMinute}`,
    `Trends: cpu=${trends.cpuTrend} (${formatSignedDelta(trends.cpuDelta, '%')}), memory=${trends.memoryTrend} (${formatSignedDelta(trends.memoryDelta, '%')}), latency=${trends.latencyTrend} (${formatSignedDelta(trends.latencyDeltaMs, 'ms')}), errorRate=${trends.errorRateTrend} (${formatSignedDelta(trends.errorRateDelta, '%')}), rpm=${trends.rpmTrend} (${formatSignedDelta(trends.rpmDelta, '')})`,
    `DB Precedent: priorResolved=${precedent.priorResolvedCount}, topVerifiedAction=${precedent.topActionId ?? 'none'}`,
  ].join('\n');
}

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  return JSON.parse(candidate);
}

/**
 * Runs DB-trained multi-metric diagnostic reasoning with:
 * 1) State-fingerprinted in-memory cache (unless force === true)
 * 2) Local OpenAI-compatible Ollama endpoint (AI_BASE_URL + AI_MODEL + strict AI_TIMEOUT_MS)
 * 3) Instant multi-metric heuristic fallback when Ollama is offline, times out, or returns invalid output.
 */
export async function analyzeIncident(
  ctx: MultiMetricAnalysisContext,
  config: AnalyzerConfig = {}
): Promise<IncidentAnalysis> {
  const snapshot = ctx.snapshot ?? synthesizeSnapshotFromIncident(ctx.incident);
  const precedent = computeHistoricalPrecedent(
    ctx.incident,
    ctx.historicalIncidents ?? [],
    ctx.historicalRecoveries ?? []
  );
  const cacheKey = buildAnalysisCacheKey(
    ctx.incident,
    snapshot,
    precedent.priorResolvedCount
  );

  if (!ctx.force && !config.bypassCache) {
    const cached = analysisCache.get(cacheKey);
    if (cached) {
      return {
        summary: cached.summary,
        probableCause: cached.probableCause,
        recommendations: [...cached.recommendations],
      };
    }
  }

  const baseUrl = config.baseUrl?.trim().replace(/\/+$/, '') || '';
  const model = config.model?.trim() || 'gemini-2.5-flash';
  const apiKey = config.apiKey?.trim();
  const timeoutMs = config.timeoutMs ?? 6000;
  const trends = computeTelemetryTrends(snapshot, ctx.recentSnapshots ?? []);
  const learnedBaseline = computeLearnedBaseline(ctx.recentSnapshots ?? []);
  const promptText = buildMultiMetricPrompt(
    ctx.incident,
    snapshot,
    trends,
    learnedBaseline,
    precedent
  );

  let resolvedAnalysis: IncidentAnalysis | null = null;

  try {
    const isAiGateway = baseUrl.includes('ai-gateway.vercel.sh');
    const isGeminiProvider =
      !isAiGateway &&
      (!baseUrl || baseUrl.includes('googleapis.com')) &&
      Boolean(apiKey) &&
      (model.toLowerCase().startsWith('gemini') ||
        apiKey!.startsWith('AIza') ||
        apiKey!.startsWith('AQ.'));

    if (isGeminiProvider && apiKey) {
      const geminiModel = model.toLowerCase().startsWith('gemini')
        ? model
        : 'gemini-2.5-flash';
      const cloudTimeout = Math.max(timeoutMs, 6000);
      const geminiPayload = JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      });

      const endpoints: Array<{ url: string; headers: Record<string, string> }> =
        apiKey.startsWith('AQ.')
          ? [
              {
                url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                headers: { 'Content-Type': 'application/json' },
              },
              {
                url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
              },
            ]
          : [
              {
                url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
              },
            ];

      for (const target of endpoints) {
        try {
          const response = await fetch(target.url, {
            method: 'POST',
            headers: target.headers,
            body: geminiPayload,
            signal: AbortSignal.timeout(cloudTimeout),
          });

          if (response.ok) {
            const payload = (await response.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
            if (rawText) {
              const parsedJson = extractJsonObject(rawText);
              const validated = analysisResponseSchema.safeParse(parsedJson);
              if (validated.success) {
                resolvedAnalysis = validated.data;
                break;
              }
            }
          }
        } catch {
          // Try next endpoint or fall back cleanly to multi-metric deterministic reasoning
        }
      }
    } else if (baseUrl) {
      const requestModel =
        isAiGateway && !model.includes('/') ? `google/${model}` : model;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: requestModel,
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content:
                'You are a deterministic JSON-only SRE diagnostics assistant. Output valid JSON only with keys summary, probableCause, recommendations.',
            },
            {
              role: 'user',
              content: promptText,
            },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = payload.choices?.[0]?.message?.content ?? '';
        if (rawText) {
          const parsedJson = extractJsonObject(rawText);
          const validated = analysisResponseSchema.safeParse(parsedJson);
          if (validated.success) {
            resolvedAnalysis = validated.data;
          }
        }
      }
    }
  } catch {
    resolvedAnalysis = null;
  }

  const finalAnalysis =
    resolvedAnalysis ??
    generateMultiMetricDeterministicAnalysis({
      ...ctx,
      snapshot,
    });

  analysisCache.set(cacheKey, finalAnalysis);
  return {
    summary: finalAnalysis.summary,
    probableCause: finalAnalysis.probableCause,
    recommendations: [...finalAnalysis.recommendations],
  };
}
