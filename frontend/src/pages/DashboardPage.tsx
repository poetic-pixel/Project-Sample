import {
  Activity,
  AlertCircle,
  ArrowRight,
  Cpu,
  Gauge,
  HardDrive,
  RefreshCw,
  Timer,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DemoAnomalyPanel } from '../components/DemoAnomalyPanel';
import { IncidentStatusBadge, SeverityBadge } from '../components/StatusBadge';
import { TelemetryCharts } from '../components/TelemetryCharts';
import { fetchDashboard, fetchMetrics } from '../services/api';
import type {
  DashboardData,
  DemoAnomalyResult,
  MetricRange,
  MetricSnapshot,
  TriggerMetric,
} from '../types';
import {
  evaluateMetricSeverity,
  formatMetricValue,
  formatTimestamp,
  METRIC_META,
} from '../utils/formatters';

interface DashboardPageProps {
  onAnnounce: (msg: string) => void;
}

export function DashboardPage({ onAnnounce }: DashboardPageProps) {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState<string | null>(null);

  const [range, setRange] = useState<MetricRange>('1h');
  const [points, setPoints] = useState<MetricSnapshot[]>([]);
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Overview | Project Sentinel';
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    setDashError(null);
    try {
      const data = await fetchDashboard();
      setDashboard(data);
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Unable to load dashboard telemetry.');
    } finally {
      setDashLoading(false);
    }
  }, []);

  const loadMetrics = useCallback(async (selectedRange: MetricRange) => {
    setMetricsLoading(true);
    setMetricsError(null);
    try {
      const data = await fetchMetrics(selectedRange);
      setPoints(data.points);
    } catch (err) {
      setMetricsError(err instanceof Error ? err.message : 'Unable to load metric history.');
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    void loadMetrics(range);
  }, [loadMetrics, range]);

  const handleAnomalyTriggered = (result: DemoAnomalyResult) => {
    onAnnounce(
      `Simulated ${result.incident.severity} anomaly triggered for ${result.incident.triggerMetric}.`
    );
    void loadDashboard();
    void loadMetrics(range);
  };

  const metrics = dashboard?.currentMetrics;

  const metricCards: Array<{
    key: TriggerMetric;
    icon: typeof Cpu;
    value: number;
  }> = metrics
    ? [
        { key: 'cpuPercent', icon: Cpu, value: metrics.cpuPercent },
        { key: 'memoryPercent', icon: HardDrive, value: metrics.memoryPercent },
        { key: 'latencyMs', icon: Timer, value: metrics.latencyMs },
        { key: 'errorRatePercent', icon: AlertCircle, value: metrics.errorRatePercent },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="main-content" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-50">
            Autonomous Operations Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Real-time simulated service health, multi-metric threshold evaluation, and self-healing readiness.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadDashboard();
            void loadMetrics(range);
          }}
          disabled={dashLoading}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${dashLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh Console
        </button>
      </div>

      {dashError ? (
        <div
          role="alert"
          className="sentinel-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-5"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-rose-100">Dashboard Telemetry Unavailable</h2>
              <p className="mt-1 text-xs text-rose-200/90">{dashError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="min-h-[36px] rounded-lg border border-rose-400/50 bg-rose-900/60 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
          >
            Retry
          </button>
        </div>
      ) : dashLoading && !dashboard ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-busy="true" aria-label="Loading current metrics">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          ))}
        </div>
      ) : dashboard && metrics ? (
        <>
          <section
            aria-label="Overall service status"
            className="sentinel-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/80 p-5"
          >
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-sky-300">
                <Gauge className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm font-semibold text-slate-100">
                    {metrics.service}
                  </span>
                  <SeverityBadge severity={dashboard.overallStatus} />
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Last simulated snapshot: {formatTimestamp(metrics.timestamp)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-6">
              <div>
                <p className="text-xs text-slate-400">Open Incidents</p>
                <p className="font-mono text-2xl font-bold text-slate-50">
                  {dashboard.openIncidents}
                </p>
              </div>
              <Link
                to="/incidents?status=open"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                <span>View Incidents</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </section>

          <section aria-label="Live telemetry metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {metricCards.map(({ key, icon: Icon, value }) => {
              const meta = METRIC_META[key];
              const severity = evaluateMetricSeverity(key, value);

              return (
                <article
                  key={key}
                  className="sentinel-card min-w-0 rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                      <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      {meta.shortLabel}
                    </span>
                    <SeverityBadge severity={severity} />
                  </div>
                  <div>
                    <p className="font-mono text-2xl font-bold text-slate-50">
                      {formatMetricValue(key, value)}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-400">
                      Warn &gt;{meta.warning}{meta.unit} &middot; Crit &gt;{meta.critical}{meta.unit}
                    </p>
                  </div>
                </article>
              );
            })}

            <article className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                  <Zap className="h-4 w-4 text-sky-400" aria-hidden="true" />
                  Throughput
                </span>
                <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                  LIVE SIM
                </span>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold text-slate-50">
                  {Math.round(metrics.requestsPerMinute)}
                  <span className="ml-1 text-xs font-normal text-slate-400">req/min</span>
                </p>
                <p className="mt-1 text-[11px] text-slate-400">Simulated ingress volume</p>
              </div>
            </article>
          </section>
        </>
      ) : null}

      <TelemetryCharts
        points={points}
        range={range}
        onRangeChange={setRange}
        loading={metricsLoading}
        error={metricsError}
        onRetry={() => void loadMetrics(range)}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <DemoAnomalyPanel onAnomalyTriggered={handleAnomalyTriggered} />
        </div>

        <section
          aria-labelledby="recent-incidents-heading"
          className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-300" aria-hidden="true" />
              <h2 id="recent-incidents-heading" className="text-base font-semibold text-slate-100">
                Recent Incidents
              </h2>
            </div>
            <Link to="/incidents" className="text-xs font-semibold text-sky-300 hover:text-sky-200">
              All Incidents &rarr;
            </Link>
          </div>

          {!dashboard || dashboard.recentIncidents.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-8 text-center">
              <p className="text-sm font-medium text-slate-300">No incidents recorded yet.</p>
              <p className="mt-1 text-xs text-slate-400">
                Trigger a preset or custom anomaly to observe autonomous detection and self-healing.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {dashboard.recentIncidents.map((incident) => (
                <li
                  key={incident.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 transition-colors hover:border-slate-700"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={incident.severity} />
                        <IncidentStatusBadge status={incident.status} />
                        <span className="font-mono text-xs text-slate-400">
                          {METRIC_META[incident.triggerMetric].shortLabel}:{' '}
                          {formatMetricValue(incident.triggerMetric, incident.observedValue)} (
                          &gt;{formatMetricValue(incident.triggerMetric, incident.thresholdValue)})
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        <Link
                          to={`/incidents/${incident.id}`}
                          className="hover:text-sky-300 hover:underline underline-offset-2"
                        >
                          {incident.title}
                        </Link>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Updated {formatTimestamp(incident.updatedAt)}
                      </p>
                    </div>

                    <Link
                      to={`/incidents/${incident.id}`}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                    >
                      Inspect
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
