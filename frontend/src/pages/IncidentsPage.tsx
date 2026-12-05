import { AlertCircle, ArrowRight, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IncidentStatusBadge, SeverityBadge } from '../components/StatusBadge';
import { fetchIncidents } from '../services/api';
import type { Incident, IncidentStatus } from '../types';
import { formatMetricValue, formatTimestamp, METRIC_META } from '../utils/formatters';

type StatusFilter = 'all' | IncidentStatus;

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'investigating', label: 'Investigating' },
  { value: 'resolved', label: 'Resolved' },
];

export function IncidentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialParam = searchParams.get('status');
  const initialFilter: StatusFilter =
    initialParam === 'open' || initialParam === 'investigating' || initialParam === 'resolved'
      ? initialParam
      : 'all';

  const [filter, setFilter] = useState<StatusFilter>(initialFilter);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Incidents | Project Sentinel';
  }, []);

  const loadIncidents = useCallback(async (selectedFilter: StatusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchIncidents(selectedFilter === 'all' ? undefined : selectedFilter);
      setIncidents(data.incidents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch incidents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIncidents(filter);
  }, [filter, loadIncidents]);

  const handleFilterChange = (next: StatusFilter) => {
    setFilter(next);
    if (next === 'all') {
      setSearchParams({});
    } else {
      setSearchParams({ status: next });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="main-content" tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-50">
            Incident Queue &amp; Triage
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Inspect threshold breaches, trigger multi-metric AI diagnosis, and approve simulated recovery actions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadIncidents(filter)}
          disabled={loading}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter incidents by status"
          className="inline-flex flex-wrap rounded-lg border border-slate-800 bg-slate-900 p-1"
        >
          {FILTERS.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => handleFilterChange(item.value)}
                className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                    : 'text-slate-300 hover:text-white border border-transparent'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <p className="font-mono text-xs text-slate-400">
          Showing {incidents.length} incident{incidents.length === 1 ? '' : 's'}
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="sentinel-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-5"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-rose-100">Failed to Load Incidents</h2>
              <p className="mt-1 text-xs text-rose-200/90">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadIncidents(filter)}
            className="min-h-[36px] rounded-lg border border-rose-400/50 bg-rose-900/60 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading incidents">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          ))}
        </div>
      ) : incidents.length === 0 ? (
        <div className="sentinel-card flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center">
          <ShieldCheck className="h-8 w-8 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-100">
            No {filter === 'all' ? '' : `${filter} `}incidents found
          </h2>
          <p className="max-w-md text-xs text-slate-400">
            All monitored thresholds on sentinel-demo-service are currently clear for this filter. Use the Dashboard Demo Anomaly &amp; Custom Resources panel to simulate a breach.
          </p>
          <Link
            to="/"
            className="mt-2 inline-flex min-h-[36px] items-center rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            Return to Overview
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {incidents.map((incident) => (
            <li
              key={incident.id}
              className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-5 transition-colors hover:border-slate-700"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={incident.severity} />
                    <IncidentStatusBadge status={incident.status} />
                    <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-300">
                      {incident.service}
                    </span>
                    {incident.analysis && (
                      <span className="inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-950/50 px-2 py-0.5 text-xs font-medium text-cyan-200">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        AI Analyzed
                      </span>
                    )}
                  </div>

                  <h2 className="text-base font-semibold text-slate-100">
                    <Link
                      to={`/incidents/${incident.id}`}
                      className="hover:text-sky-300 hover:underline underline-offset-2"
                    >
                      {incident.title}
                    </Link>
                  </h2>

                  <p className="text-xs leading-relaxed text-slate-300">{incident.description}</p>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-1 font-mono text-xs text-slate-400">
                    <span>
                      Metric:{' '}
                      <strong className="text-slate-200">
                        {METRIC_META[incident.triggerMetric].label}
                      </strong>
                    </span>
                    <span>
                      Observed:{' '}
                      <strong className="text-slate-100">
                        {formatMetricValue(incident.triggerMetric, incident.observedValue)}
                      </strong>
                    </span>
                    <span>
                      Threshold: &gt;
                      {formatMetricValue(incident.triggerMetric, incident.thresholdValue)}
                    </span>
                    <span>Created: {formatTimestamp(incident.createdAt)}</span>
                  </div>
                </div>

                <Link
                  to={`/incidents/${incident.id}`}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
                >
                  <span>Details &amp; Self-Healing</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
