import { AlertTriangle, Flame, Loader2, SlidersHorizontal, Sparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { triggerDemoAnomaly } from '../services/api';
import type {
  CustomMetricsInput,
  DemoAnomalyResult,
  IncidentSeverity,
  TriggerMetric,
} from '../types';
import { evaluateMetricSeverity, METRIC_META } from '../utils/formatters';
import { SimulatedBadge } from './StatusBadge';

interface DemoAnomalyPanelProps {
  onAnomalyTriggered: (result: DemoAnomalyResult) => void;
}

const METRIC_OPTIONS: TriggerMetric[] = [
  'cpuPercent',
  'memoryPercent',
  'latencyMs',
  'errorRatePercent',
];

interface CustomFormState {
  cpuPercent: string;
  memoryPercent: string;
  latencyMs: string;
  errorRatePercent: string;
  requestsPerMinute: string;
}

const INITIAL_CUSTOM_STATE: CustomFormState = {
  cpuPercent: '95.5',
  memoryPercent: '62.0',
  latencyMs: '240',
  errorRatePercent: '0.5',
  requestsPerMinute: '280',
};

const QUICK_SCENARIOS: Array<{
  label: string;
  targetMetric: TriggerMetric;
  values: CustomFormState;
}> = [
  {
    label: 'CPU Spin (Low RPM)',
    targetMetric: 'cpuPercent',
    values: {
      cpuPercent: '95.5',
      memoryPercent: '62.0',
      latencyMs: '240',
      errorRatePercent: '0.5',
      requestsPerMinute: '280',
    },
  },
  {
    label: 'Traffic Surge',
    targetMetric: 'cpuPercent',
    values: {
      cpuPercent: '94.2',
      memoryPercent: '76.0',
      latencyMs: '410',
      errorRatePercent: '1.1',
      requestsPerMinute: '2450',
    },
  },
  {
    label: 'Latency + Errors',
    targetMetric: 'latencyMs',
    values: {
      cpuPercent: '68.0',
      memoryPercent: '71.0',
      latencyMs: '1380',
      errorRatePercent: '6.4',
      requestsPerMinute: '1620',
    },
  },
  {
    label: 'Memory Bloat',
    targetMetric: 'memoryPercent',
    values: {
      cpuPercent: '74.0',
      memoryPercent: '96.2',
      latencyMs: '640',
      errorRatePercent: '1.4',
      requestsPerMinute: '540',
    },
  },
];

export function DemoAnomalyPanel({ onAnomalyTriggered }: DemoAnomalyPanelProps) {
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [metric, setMetric] = useState<TriggerMetric>('cpuPercent');
  const [level, setLevel] = useState<IncidentSeverity>('critical');
  const [customForm, setCustomForm] = useState<CustomFormState>(INITIAL_CUSTOM_STATE);
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<DemoAnomalyResult | null>(null);

  const parseField = (raw: string, min: number, max: number): number | null => {
    if (raw.trim() === '') return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < min || num > max) return null;
    return num;
  };

  const cpuVal = parseField(customForm.cpuPercent, 0, 100);
  const memVal = parseField(customForm.memoryPercent, 0, 100);
  const latVal = parseField(customForm.latencyMs, 0, 60000);
  const errVal = parseField(customForm.errorRatePercent, 0, 100);
  const rpmVal = parseField(customForm.requestsPerMinute, 0, 1000000);

  const applyScenario = (scenario: (typeof QUICK_SCENARIOS)[number]) => {
    setMetric(scenario.targetMetric);
    setCustomForm(scenario.values);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (mode === 'preset') {
      setSubmitting(true);
      try {
        const result = await triggerDemoAnomaly(metric, level);
        setLastResult(result);
        onAnomalyTriggered(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to inject simulated anomaly.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Validate custom resource consumption inputs
    setTouchedFields({
      cpuPercent: true,
      memoryPercent: true,
      latencyMs: true,
      errorRatePercent: true,
      requestsPerMinute: true,
    });

    if (cpuVal === null || memVal === null || latVal === null || errVal === null || rpmVal === null) {
      setError('Please enter valid numeric values within allowed ranges for all resource fields.');
      return;
    }

    const customMetrics: CustomMetricsInput = {
      cpuPercent: cpuVal,
      memoryPercent: memVal,
      latencyMs: latVal,
      errorRatePercent: errVal,
      requestsPerMinute: rpmVal,
    };

    // Determine effective breached metric & severity from strict > rules
    const numericMap: Record<TriggerMetric, number> = {
      cpuPercent: cpuVal,
      memoryPercent: memVal,
      latencyMs: latVal,
      errorRatePercent: errVal,
    };

    let effectiveMetric = metric;
    let effectiveSeverity = evaluateMetricSeverity(effectiveMetric, numericMap[effectiveMetric]);
    if (effectiveSeverity === 'healthy') {
      const breached = METRIC_OPTIONS.find(
        (m) => evaluateMetricSeverity(m, numericMap[m]) !== 'healthy'
      );
      if (breached) {
        effectiveMetric = breached;
        effectiveSeverity = evaluateMetricSeverity(breached, numericMap[breached]);
      }
    }

    const derivedLevel: IncidentSeverity =
      effectiveSeverity === 'critical' ? 'critical' : 'warning';

    setSubmitting(true);
    try {
      const result = await triggerDemoAnomaly(effectiveMetric, derivedLevel, customMetrics);
      setLastResult(result);
      onAnomalyTriggered(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inject custom resource profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="demo-anomaly-heading"
      className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <h2 id="demo-anomaly-heading" className="text-base font-semibold text-slate-100">
            Demo Anomaly &amp; Custom Resources
          </h2>
        </div>
        <SimulatedBadge label="SIMULATED TELEMETRY" />
      </div>

      <p className="mb-4 text-xs leading-relaxed text-slate-400">
        Inject preset spikes or custom resource consumption profiles on{' '}
        <span className="font-mono text-slate-300">sentinel-demo-service</span> to test detection and multi-metric diagnosis.
      </p>

      <div
        role="group"
        aria-label="Anomaly injection mode"
        className="mb-4 grid grid-cols-2 rounded-lg border border-slate-800 bg-slate-950 p-1"
      >
        <button
          type="button"
          aria-pressed={mode === 'preset'}
          onClick={() => {
            setMode('preset');
            setError(null);
          }}
          className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
            mode === 'preset'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
              : 'text-slate-300 hover:text-white border border-transparent'
          }`}
        >
          Preset Anomaly
        </button>
        <button
          type="button"
          aria-pressed={mode === 'custom'}
          onClick={() => {
            setMode('custom');
            setError(null);
          }}
          className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
            mode === 'custom'
              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
              : 'text-slate-300 hover:text-white border border-transparent'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Custom Resource Profile
        </button>
      </div>

      <form
        aria-labelledby="demo-anomaly-heading"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
        noValidate
      >
        <div>
          <label
            htmlFor="anomaly-metric"
            className="mb-1.5 block text-xs font-medium text-slate-300"
          >
            Primary Trigger Metric
          </label>
          <select
            id="anomaly-metric"
            name="metric"
            value={metric}
            onChange={(e) => setMetric(e.target.value as TriggerMetric)}
            className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            {METRIC_OPTIONS.map((key) => {
              const meta = METRIC_META[key];
              return (
                <option key={key} value={key}>
                  {meta.label} (Warn &gt; {meta.warning}
                  {meta.unit} | Crit &gt; {meta.critical}
                  {meta.unit})
                </option>
              );
            })}
          </select>
        </div>

        {mode === 'preset' ? (
          <fieldset>
            <legend className="mb-1.5 block text-xs font-medium text-slate-300">
              Severity Level
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <label
                htmlFor="severity-warning"
                className={`min-h-[44px] cursor-pointer inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  level === 'warning'
                    ? 'border-amber-500/60 bg-amber-950/70 text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <input
                  id="severity-warning"
                  type="radio"
                  name="level"
                  value="warning"
                  checked={level === 'warning'}
                  onChange={() => setLevel('warning')}
                  className="sr-only"
                />
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Warning</span>
              </label>

              <label
                htmlFor="severity-critical"
                className={`min-h-[44px] cursor-pointer inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  level === 'critical'
                    ? 'border-rose-500/60 bg-rose-950/70 text-rose-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <input
                  id="severity-critical"
                  type="radio"
                  name="level"
                  value="critical"
                  checked={level === 'critical'}
                  onChange={() => setLevel('critical')}
                  className="sr-only"
                />
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Critical</span>
              </label>
            </div>
          </fieldset>
        ) : (
          <fieldset className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <legend className="px-1 text-xs font-semibold text-cyan-200">
              Custom Resource Consumption Inputs
            </legend>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_SCENARIOS.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  onClick={() => applyScenario(sc)}
                  className="min-h-[28px] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200"
                >
                  {sc.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="custom-cpu" className="mb-1 block text-xs font-medium text-slate-300">
                  CPU (%)
                </label>
                <p id="custom-cpu-hint" className="mb-1 text-[11px] text-slate-400">
                  0–100 (Warn &gt;80)
                </p>
                <input
                  id="custom-cpu"
                  name="cpuPercent"
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  required
                  aria-describedby="custom-cpu-hint"
                  aria-invalid={touchedFields.cpuPercent && cpuVal === null ? true : undefined}
                  value={customForm.cpuPercent}
                  onChange={(e) => setCustomForm((prev) => ({ ...prev, cpuPercent: e.target.value }))}
                  onBlur={() => setTouchedFields((prev) => ({ ...prev, cpuPercent: true }))}
                  className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="custom-memory" className="mb-1 block text-xs font-medium text-slate-300">
                  Memory (%)
                </label>
                <p id="custom-memory-hint" className="mb-1 text-[11px] text-slate-400">
                  0–100 (Warn &gt;82)
                </p>
                <input
                  id="custom-memory"
                  name="memoryPercent"
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  required
                  aria-describedby="custom-memory-hint"
                  aria-invalid={touchedFields.memoryPercent && memVal === null ? true : undefined}
                  value={customForm.memoryPercent}
                  onChange={(e) =>
                    setCustomForm((prev) => ({ ...prev, memoryPercent: e.target.value }))
                  }
                  onBlur={() => setTouchedFields((prev) => ({ ...prev, memoryPercent: true }))}
                  className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="custom-latency" className="mb-1 block text-xs font-medium text-slate-300">
                  Latency (ms)
                </label>
                <p id="custom-latency-hint" className="mb-1 text-[11px] text-slate-400">
                  &ge;0 (Warn &gt;500)
                </p>
                <input
                  id="custom-latency"
                  name="latencyMs"
                  type="number"
                  step="1"
                  min={0}
                  max={60000}
                  required
                  aria-describedby="custom-latency-hint"
                  aria-invalid={touchedFields.latencyMs && latVal === null ? true : undefined}
                  value={customForm.latencyMs}
                  onChange={(e) => setCustomForm((prev) => ({ ...prev, latencyMs: e.target.value }))}
                  onBlur={() => setTouchedFields((prev) => ({ ...prev, latencyMs: true }))}
                  className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="custom-error" className="mb-1 block text-xs font-medium text-slate-300">
                  Error Rate (%)
                </label>
                <p id="custom-error-hint" className="mb-1 text-[11px] text-slate-400">
                  0–100 (Warn &gt;3)
                </p>
                <input
                  id="custom-error"
                  name="errorRatePercent"
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  required
                  aria-describedby="custom-error-hint"
                  aria-invalid={touchedFields.errorRatePercent && errVal === null ? true : undefined}
                  value={customForm.errorRatePercent}
                  onChange={(e) =>
                    setCustomForm((prev) => ({ ...prev, errorRatePercent: e.target.value }))
                  }
                  onBlur={() => setTouchedFields((prev) => ({ ...prev, errorRatePercent: true }))}
                  className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="custom-rpm" className="mb-1 block text-xs font-medium text-slate-300">
                Throughput (Requests / min)
              </label>
              <p id="custom-rpm-hint" className="mb-1 text-[11px] text-slate-400">
                Low RPM (&lt;800) vs high RPM (&ge;1500) shapes multi-metric AI diagnosis
              </p>
              <input
                id="custom-rpm"
                name="requestsPerMinute"
                type="number"
                step="10"
                min={0}
                max={1000000}
                required
                aria-describedby="custom-rpm-hint"
                aria-invalid={touchedFields.requestsPerMinute && rpmVal === null ? true : undefined}
                value={customForm.requestsPerMinute}
                onChange={(e) =>
                  setCustomForm((prev) => ({ ...prev, requestsPerMinute: e.target.value }))
                }
                onBlur={() => setTouchedFields((prev) => ({ ...prev, requestsPerMinute: true }))}
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-100"
              />
            </div>
          </fieldset>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>
            {submitting
              ? 'Injecting Simulated Telemetry...'
              : mode === 'custom'
                ? 'Inject Custom Resource Profile'
                : 'Inject Simulated Anomaly'}
          </span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/60 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {lastResult && !error && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-cyan-500/30 bg-cyan-950/40 p-3 text-xs text-cyan-100"
        >
          <p className="font-semibold">
            Simulated {lastResult.incident.severity.toUpperCase()} incident recorded
          </p>
          <p className="mt-1 text-slate-300">
            {lastResult.incident.title} ({lastResult.incident.observedValue}
            {METRIC_META[lastResult.incident.triggerMetric].unit})
          </p>
          <Link
            to={`/incidents/${lastResult.incident.id}`}
            className="mt-2 inline-block font-semibold text-sky-300 underline underline-offset-2 hover:text-sky-200"
          >
            Inspect Full Snapshot &amp; Run AI Diagnosis &rarr;
          </Link>
        </div>
      )}
    </section>
  );
}
