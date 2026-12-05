import {
  AlertCircle,
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IncidentStatusBadge, SeverityBadge, SimulatedBadge } from '../components/StatusBadge';
import {
  analyzeIncident,
  approveRecovery,
  fetchDashboard,
  fetchIncidentById,
  fetchMetrics,
  updateIncidentStatus,
} from '../services/api';
import type {
  Incident,
  IncidentStatus,
  MetricSnapshot,
  RecoveryActionId,
  SimulatedRecoveryReceipt,
} from '../types';
import {
  evaluateMetricSeverity,
  formatMetricValue,
  formatTimestamp,
  METRIC_META,
  SIMULATED_RECOVERY_ACTIONS,
  type SimulatedActionOption,
} from '../utils/formatters';

interface IncidentDetailPageProps {
  onAnnounce: (msg: string) => void;
}

const STATUS_OPTIONS: IncidentStatus[] = ['open', 'investigating', 'resolved'];

function pickCorrelatedSnapshot(
  incident: Incident,
  points: MetricSnapshot[],
  fallbackSnapshot: MetricSnapshot | null
): MetricSnapshot | null {
  const servicePoints = points.filter((p) => p.service === incident.service);
  if (servicePoints.length === 0) return fallbackSnapshot;

  const incidentTimeMs = new Date(incident.updatedAt).getTime();

  // For resolved incidents, prefer the synced snapshot recorded at/after resolution
  if (incident.status === 'resolved') {
    const candidates = fallbackSnapshot ? [...servicePoints, fallbackSnapshot] : servicePoints;
    let closest = candidates[0];
    let closestDiff = Math.abs(new Date(closest.timestamp).getTime() - incidentTimeMs);

    for (const pt of candidates) {
      const diff = Math.abs(new Date(pt.timestamp).getTime() - incidentTimeMs);
      if (diff < closestDiff) {
        closest = pt;
        closestDiff = diff;
      }
    }
    return closest;
  }

  // For open/investigating incidents, prefer the live/latest snapshot if it breaches the triggerMetric
  if (
    fallbackSnapshot &&
    fallbackSnapshot.service === incident.service &&
    evaluateMetricSeverity(
      incident.triggerMetric,
      fallbackSnapshot[incident.triggerMetric]
    ) !== 'healthy'
  ) {
    return fallbackSnapshot;
  }

  const exactMatches = servicePoints.filter(
    (p) => p[incident.triggerMetric] === incident.observedValue
  );
  const pool = exactMatches.length > 0 ? exactMatches : servicePoints;

  let best = pool[0];
  let bestDiff = Math.abs(new Date(best.timestamp).getTime() - incidentTimeMs);

  for (const pt of pool) {
    const diff = Math.abs(new Date(pt.timestamp).getTime() - incidentTimeMs);
    if (diff < bestDiff) {
      best = pt;
      bestDiff = diff;
    }
  }

  return best;
}

function computeHealthyBaseline(points: MetricSnapshot[]): MetricSnapshot | null {
  if (points.length === 0) return null;
  const healthy = points.filter(
    (p) =>
      evaluateMetricSeverity('cpuPercent', p.cpuPercent) === 'healthy' &&
      evaluateMetricSeverity('memoryPercent', p.memoryPercent) === 'healthy' &&
      evaluateMetricSeverity('latencyMs', p.latencyMs) === 'healthy' &&
      evaluateMetricSeverity('errorRatePercent', p.errorRatePercent) === 'healthy'
  );
  const pool = healthy.length > 0 ? healthy : points;
  const avg = (fn: (s: MetricSnapshot) => number) =>
    pool.reduce((sum, item) => sum + fn(item), 0) / pool.length;

  return {
    timestamp: pool[pool.length - 1].timestamp,
    service: pool[0].service,
    cpuPercent: Number(avg((s) => s.cpuPercent).toFixed(1)),
    memoryPercent: Number(avg((s) => s.memoryPercent).toFixed(1)),
    latencyMs: Math.round(avg((s) => s.latencyMs)),
    errorRatePercent: Number(avg((s) => s.errorRatePercent).toFixed(1)),
    requestsPerMinute: Math.round(avg((s) => s.requestsPerMinute)),
  };
}

function parseSummaryPattern(summary: string): { pattern: string | null; body: string } {
  const match = summary.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (!match) return { pattern: null, body: summary };
  return { pattern: match[1], body: match[2] };
}

function splitCauseClauses(probableCause: string): Array<{ label: string | null; text: string }> {
  const parts = probableCause
    .split(/(?=\b(?:Root Driver|Ruled Out|Context|DB Precedent):)/g)
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.map((part) => {
    const m = part.match(/^(Root Driver|Ruled Out|Context|DB Precedent):\s*(.*)$/);
    if (!m) return { label: null, text: part };
    return { label: m[1], text: m[2] };
  });
}

function parseRecommendation(rec: string): { tag: string | null; text: string } {
  const m = rec.match(
    /^(Primary Action|Verification Target|Trade-off Guard|Historical DB Insight):\s*(.*)$/
  );
  if (!m) return { tag: null, text: rec };
  return { tag: m[1], text: m[2] };
}

function renderWithHighlightedActions(text: string) {
  const parts = text.split(/(clear_demo_cache|scale_demo_worker|restart_demo_service)/g);
  return parts.map((part, idx) =>
    part === 'clear_demo_cache' ||
    part === 'scale_demo_worker' ||
    part === 'restart_demo_service' ? (
      <code
        key={idx}
        className="mx-0.5 rounded border border-cyan-500/40 bg-cyan-950/60 px-1.5 py-0.5 font-mono text-xs font-semibold text-cyan-200"
      >
        {part}
      </code>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function IncidentDetailPage({ onAnnounce }: IncidentDetailPageProps) {
  const { id } = useParams<{ id: string }>();

  const [incident, setIncident] = useState<Incident | null>(null);
  const [resourceSnapshot, setResourceSnapshot] = useState<MetricSnapshot | null>(null);
  const [baselineSnapshot, setBaselineSnapshot] = useState<MetricSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusUpdating, setStatusUpdating] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<SimulatedActionOption | null>(null);
  const [approving, setApproving] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryReceipt, setRecoveryReceipt] = useState<SimulatedRecoveryReceipt | null>(null);

  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const loadIncident = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [{ incident: loaded }, metricsRes, dashRes] = await Promise.all([
        fetchIncidentById(id),
        fetchMetrics('24h').catch(() => ({ points: [] as MetricSnapshot[] })),
        fetchDashboard().catch(() => null),
      ]);
      setIncident(loaded);
      setResourceSnapshot(
        pickCorrelatedSnapshot(loaded, metricsRes.points, dashRes?.currentMetrics ?? null)
      );
      setBaselineSnapshot(computeHealthyBaseline(metricsRes.points));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load incident details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadIncident();
  }, [loadIncident]);

  useEffect(() => {
    document.title = incident
      ? `${incident.title} | Project Sentinel`
      : 'Incident Details | Project Sentinel';
  }, [incident]);

  const handleStatusChange = async (nextStatus: IncidentStatus) => {
    if (!incident || incident.status === nextStatus) return;
    setStatusUpdating(true);
    setStatusError(null);
    try {
      const { incident: updated } = await updateIncidentStatus(incident.id, nextStatus);

      const [postMetrics, postDash] = await Promise.all([
        fetchMetrics('24h').catch(() => ({ points: [] as MetricSnapshot[] })),
        fetchDashboard().catch(() => null),
      ]);

      setIncident(updated);
      setResourceSnapshot(
        pickCorrelatedSnapshot(updated, postMetrics.points, postDash?.currentMetrics ?? null)
      );
      setBaselineSnapshot(computeHealthyBaseline(postMetrics.points));
      onAnnounce(
        `Incident status updated to ${updated.status} and synced with full observed resource snapshot.`
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleRunAnalysis = async (force = false) => {
    if (!incident) return;
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const { analysis } = await analyzeIncident(incident.id, { force });
      setIncident((prev) => (prev ? { ...prev, analysis } : prev));
      onAnnounce(
        force
          ? 'Forced multi-metric root cause analysis completed.'
          : 'Multi-metric root cause analysis completed.'
      );
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed to run analysis.');
    } finally {
      setAnalyzing(false);
    }
  };

  const openApprovalDialog = (action: SimulatedActionOption) => {
    setPendingAction(action);
    setRecoveryError(null);
    dialogRef.current?.showModal();
  };

  const closeApprovalDialog = () => {
    dialogRef.current?.close();
    setPendingAction(null);
  };

  const handleConfirmApproval = async (actionId: RecoveryActionId) => {
    if (!incident) return;
    setApproving(true);
    setRecoveryError(null);
    try {
      const { recovery } = await approveRecovery(incident.id, actionId);
      setRecoveryReceipt(recovery);
      closeApprovalDialog();
      onAnnounce(`Simulated recovery action ${recovery.actionId} verified.`);
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Failed to approve recovery.');
      closeApprovalDialog();
    } finally {
      setApproving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading incident details">
        <div className="h-8 w-48 animate-pulse rounded bg-slate-800" />
        <div className="h-44 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        <div className="h-56 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      </div>
    );
  }

  if (error || !incident) {
    return (
      <div className="space-y-4">
        <Link
          to="/incidents"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Incidents
        </Link>
        <div
          role="alert"
          className="sentinel-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-6"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
            <div>
              <h1 id="main-content" tabIndex={-1} className="text-lg font-semibold text-rose-100">
                Unable to Load Incident
              </h1>
              <p className="mt-1 text-sm text-rose-200/90">
                {error || 'Incident record was not found.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadIncident()}
            className="min-h-[38px] rounded-lg border border-rose-400/50 bg-rose-900/60 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const metricMeta = METRIC_META[incident.triggerMetric];
  const ratio = Math.min(
    100,
    Math.round((incident.observedValue / Math.max(incident.thresholdValue * 1.4, 1)) * 100)
  );

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb">
        <Link
          to="/incidents"
          className="inline-flex min-h-[32px] items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Incidents
        </Link>
      </nav>

      {/* Incident Header & Full Resource Snapshot */}
      <section className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/80 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={incident.severity} />
              <IncidentStatusBadge status={incident.status} />
              <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-300">
                {incident.service}
              </span>
              <span className="font-mono text-xs text-slate-500">ID: {incident.id}</span>
            </div>
            <h1 id="main-content" tabIndex={-1} className="text-xl font-bold tracking-tight text-slate-50">
              {incident.title}
            </h1>
            <p className="text-sm text-slate-300">{incident.description}</p>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-400">Lifecycle Status</span>
            <div
              role="group"
              aria-label="Incident lifecycle status"
              className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-1"
            >
              {STATUS_OPTIONS.map((statusOption) => {
                const active = incident.status === statusOption;
                return (
                  <button
                    key={statusOption}
                    type="button"
                    disabled={statusUpdating}
                    aria-pressed={active}
                    onClick={() => void handleStatusChange(statusOption)}
                    className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                      active
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                        : 'text-slate-300 hover:text-white border border-transparent'
                    } disabled:opacity-50`}
                  >
                    {statusOption}
                  </button>
                );
              })}
            </div>
            {statusError && (
              <p role="alert" className="text-xs text-rose-300">
                {statusError}
              </p>
            )}
          </div>
        </div>

        <div className="mt-6 grid gap-4 rounded-lg border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-slate-400">Trigger Metric</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-100">{metricMeta.label}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Observed Value</p>
            <p className="mt-1 font-mono text-lg font-bold text-rose-300">
              {formatMetricValue(incident.triggerMetric, incident.observedValue)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Breached Threshold</p>
            <p className="mt-1 font-mono text-lg font-bold text-amber-300">
              &gt; {formatMetricValue(incident.triggerMetric, incident.thresholdValue)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Timeline</p>
            <p className="mt-1 text-xs text-slate-300">Created: {formatTimestamp(incident.createdAt)}</p>
            <p className="text-xs text-slate-400">Updated: {formatTimestamp(incident.updatedAt)}</p>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex justify-between text-xs text-slate-400">
            <span>Observed vs Threshold Intensity</span>
            <span className="font-mono">{ratio}% of ceiling scale</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full ${
                incident.severity === 'critical' ? 'bg-rose-500' : 'bg-amber-400'
              }`}
              style={{ width: `${ratio}%` }}
            />
          </div>
        </div>

        {/* Full Correlated Resource Consumption Snapshot */}
        {resourceSnapshot && (
          <div className="mt-5 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Full Observed Resource Snapshot
                </h2>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    incident.status === 'resolved'
                      ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-200'
                      : 'border-sky-500/40 bg-sky-950/60 text-sky-200'
                  }`}
                >
                  {incident.status === 'resolved'
                    ? 'Synced (Post-Resolution)'
                    : 'Synced (Active Telemetry)'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                Captured {formatTimestamp(resourceSnapshot.timestamp)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
              {(
                ['cpuPercent', 'memoryPercent', 'latencyMs', 'errorRatePercent'] as const
              ).map((key) => {
                const val = resourceSnapshot[key];
                const sev = evaluateMetricSeverity(key, val);
                const baseVal = baselineSnapshot ? baselineSnapshot[key] : null;
                return (
                  <div
                    key={key}
                    className="min-w-0 rounded-md border border-slate-800 bg-slate-900/70 p-3 flex flex-col justify-between gap-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-medium text-slate-400">
                        {METRIC_META[key].shortLabel}
                      </span>
                      <SeverityBadge severity={sev} />
                    </div>
                    <div>
                      <span className="font-mono text-base font-bold text-slate-100">
                        {formatMetricValue(key, val)}
                      </span>
                      {baseVal !== null && (
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          24h avg ~{formatMetricValue(key, baseVal)}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
              <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/70 p-3 flex flex-col justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400">Throughput</span>
                <div>
                  <span className="font-mono text-base font-bold text-slate-100">
                    {Math.round(resourceSnapshot.requestsPerMinute)} RPM
                  </span>
                  {baselineSnapshot && (
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      24h avg ~{Math.round(baselineSnapshot.requestsPerMinute)} RPM
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Multi-Metric AI Root Cause Analysis Panel */}
        <section
          aria-labelledby="ai-analysis-heading"
          className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BrainCircuit className="h-5 w-5 text-sky-300" aria-hidden="true" />
                <h2 id="ai-analysis-heading" className="text-base font-semibold text-slate-100">
                  Multi-Metric Diagnostic Reasoning
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunAnalysis(false)}
                  disabled={analyzing}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-sky-400/50 bg-sky-500/20 px-3.5 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-60"
                >
                  {analyzing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  <span>
                    {analyzing
                      ? 'Reasoning...'
                      : incident.analysis
                        ? 'Re-check (Cached)'
                        : 'Run AI Root Cause Analysis'}
                  </span>
                </button>
                {incident.analysis && (
                  <button
                    type="button"
                    onClick={() => void handleRunAnalysis(true)}
                    disabled={analyzing}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Force Refresh
                  </button>
                )}
              </div>
            </div>

            {analysisError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
              >
                {analysisError}
              </div>
            )}

            {incident.analysis ? (
              (() => {
                const { pattern, body } = parseSummaryPattern(incident.analysis.summary);
                const clauses = splitCauseClauses(incident.analysis.probableCause);
                return (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                          Multi-Metric Telemetry Summary
                        </h3>
                        {pattern && (
                          <span className="rounded-full border border-sky-500/40 bg-sky-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">
                            {pattern}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed text-slate-100">{body}</p>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                        Diagnostic Reason (&ldquo;Why&rdquo;)
                      </h3>
                      <div className="space-y-2">
                        {clauses.map((clause, idx) => (
                          <p key={idx} className="text-sm leading-relaxed text-slate-200">
                            {clause.label && (
                              <span
                                className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                                  clause.label === 'DB Precedent'
                                    ? 'border border-cyan-500/40 bg-cyan-950/60 text-cyan-200'
                                    : clause.label === 'Ruled Out'
                                      ? 'border border-slate-700 bg-slate-900 text-slate-300'
                                      : 'border border-amber-500/40 bg-amber-950/50 text-amber-200'
                                }`}
                              >
                                {clause.label}
                              </span>
                            )}
                            {renderWithHighlightedActions(clause.text)}
                          </p>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                        Context-Specific Rectifications &amp; Trade-offs
                      </h3>
                      <ul className="space-y-2.5 text-sm text-slate-200">
                        {incident.analysis.recommendations.map((rec, index) => {
                          const { tag, text } = parseRecommendation(rec);
                          const tagStyle =
                            tag === 'Primary Action'
                              ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-200'
                              : tag === 'Trade-off Guard'
                                ? 'border-amber-500/40 bg-amber-950/60 text-amber-200'
                                : tag === 'Historical DB Insight'
                                  ? 'border-cyan-500/40 bg-cyan-950/60 text-cyan-200'
                                  : 'border-sky-500/40 bg-sky-950/60 text-sky-200';
                          return (
                            <li
                              key={index}
                              className="rounded-md border border-slate-800/80 bg-slate-900/50 p-3 leading-relaxed"
                            >
                              {tag && (
                                <span
                                  className={`mb-1.5 inline-block rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${tagStyle}`}
                                >
                                  {tag}
                                </span>
                              )}
                              <p>{renderWithHighlightedActions(text)}</p>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/40 p-8 text-center">
                <p className="text-sm font-medium text-slate-300">
                  No diagnostic reasoning generated yet.
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Click &ldquo;Run AI Root Cause Analysis&rdquo; to evaluate the full resource snapshot &amp; trends via local Ollama (with fingerprinted caching and instant multi-metric deterministic fallback).
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Human-Approved Simulated Recovery Panel */}
        <section
          aria-labelledby="simulated-recovery-heading"
          className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-5 w-5 text-cyan-300" aria-hidden="true" />
              <h2 id="simulated-recovery-heading" className="text-base font-semibold text-slate-100">
                Human-Approved Simulated Recovery
              </h2>
            </div>
            <SimulatedBadge label="SIMULATED ONLY" />
          </div>

          <div className="flex items-start gap-2.5 rounded-lg border border-cyan-500/30 bg-cyan-950/40 p-3 text-xs text-cyan-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
            <p>
              <strong>Human-in-the-Loop Safeguard:</strong> All actions below are strictly simulated allowlisted demo playbooks. No real servers, OS processes, or cloud resources are modified.
            </p>
          </div>

          <ul className="space-y-3">
            {SIMULATED_RECOVERY_ACTIONS.map((action) => (
              <li
                key={action.actionId}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-100">{action.title}</h3>
                      <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300">
                        {action.actionId}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{action.description}</p>
                    <p className="text-[11px] text-slate-400">{action.safetyNote}</p>
                  </div>

                  <button
                    type="button"
                    disabled={approving}
                    onClick={() => openApprovalDialog(action)}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-3.5 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Approve &amp; Simulate
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {recoveryError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
            >
              {recoveryError}
            </div>
          )}

          {recoveryReceipt && (
            <div
              role="status"
              className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-4 text-xs"
            >
              <div className="flex items-center gap-2 font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                <span>Simulated Recovery Verified</span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-200">
                <div>
                  <dt className="text-slate-400">actionId</dt>
                  <dd>{recoveryReceipt.actionId}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">status / verified</dt>
                  <dd>
                    {recoveryReceipt.status} / {String(recoveryReceipt.verified)}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-slate-200">{recoveryReceipt.message}</p>
              {incident.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={statusUpdating}
                  onClick={() => void handleStatusChange('resolved')}
                  className="mt-3 inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-emerald-400/50 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark Incident Resolved &amp; Sync Snapshot
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Native <dialog> modal for explicit human-in-the-loop approval */}
      <dialog
        ref={dialogRef}
        aria-labelledby="approval-dialog-title"
        className="sentinel-dialog"
        onCancel={(e) => {
          e.preventDefault();
          if (!approving) closeApprovalDialog();
        }}
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="approval-dialog-title" className="text-base font-semibold text-slate-50">
              Confirm Simulated Recovery Action
            </h2>
            <SimulatedBadge label="SIMULATED" />
          </div>

          {pendingAction && (
            <div className="space-y-3 text-sm text-slate-300">
              <p>
                You are approving the allowlisted simulated action{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">
                  {pendingAction.actionId}
                </code>{' '}
                for <strong className="text-slate-100">{incident.service}</strong>.
              </p>
              <p className="text-xs text-slate-400">{pendingAction.safetyNote}</p>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={approving}
              onClick={closeApprovalDialog}
              className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              Cancel
            </button>
            {pendingAction && (
              <button
                type="button"
                disabled={approving}
                onClick={() => void handleConfirmApproval(pendingAction.actionId)}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-cyan-400/60 bg-cyan-500/25 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/35 disabled:opacity-50"
              >
                {approving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{approving ? 'Recording...' : 'Confirm Simulated Execution'}</span>
              </button>
            )}
          </div>
        </div>
      </dialog>
    </div>
  );
}
