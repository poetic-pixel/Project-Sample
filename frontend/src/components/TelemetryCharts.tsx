import { AlertCircle, BarChart3, RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MetricRange, MetricSnapshot } from '../types';
import { formatShortTime } from '../utils/formatters';

interface TelemetryChartsProps {
  points: MetricSnapshot[];
  range: MetricRange;
  onRangeChange: (range: MetricRange) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const RANGES: MetricRange[] = ['1h', '6h', '24h'];

export function TelemetryCharts({
  points,
  range,
  onRangeChange,
  loading,
  error,
  onRetry,
}: TelemetryChartsProps) {
  const chartData = points.map((p) => ({
    ...p,
    timeLabel: formatShortTime(p.timestamp),
  }));

  return (
    <section
      aria-labelledby="telemetry-heading"
      className="sentinel-card rounded-xl border border-slate-800 bg-slate-900/70 p-5"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="telemetry-heading" className="text-base font-semibold text-slate-100">
            Simulated Telemetry Time Series
          </h2>
          <p className="text-xs text-slate-400">
            Historical CPU, Memory, P95 Latency, and Error Rate trends with threshold markers
          </p>
        </div>

        <div
          role="group"
          aria-label="Telemetry time range"
          className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-1"
        >
          {RANGES.map((option) => {
            const active = range === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => onRangeChange(option)}
                className={`min-h-[32px] rounded-md px-3 py-1 text-xs font-semibold uppercase tracking-wider transition-colors ${
                  active
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-lg border border-rose-500/30 bg-rose-950/30 p-8 text-center"
        >
          <AlertCircle className="h-6 w-6 text-rose-300" aria-hidden="true" />
          <p className="text-sm text-rose-200">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-900/50 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry Telemetry
          </button>
        </div>
      ) : loading && points.length === 0 ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading telemetry charts">
          <div className="h-64 animate-pulse rounded-lg border border-slate-800 bg-slate-950/70" />
          <div className="h-64 animate-pulse rounded-lg border border-slate-800 bg-slate-950/70" />
        </div>
      ) : points.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-10 text-center">
          <BarChart3 className="h-7 w-7 text-slate-500" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-300">
            No telemetry points recorded in the last {range}.
          </p>
          <p className="text-xs text-slate-400">
            Seed simulated history or trigger a demo anomaly to populate the timeline.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <figure className="rounded-lg border border-slate-800/90 bg-slate-950/70 p-4">
            <figcaption className="mb-3 flex items-center justify-between text-xs font-medium text-slate-300">
              <span>Compute &amp; Memory (%)</span>
              <span className="font-mono text-slate-400">Warn: 80% / 82%</span>
            </figcaption>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="memGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#a78bfa" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#a78bfa" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="timeLabel"
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      color: '#f1f5f9',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#cbd5e1' }} />
                  <ReferenceLine y={80} stroke="#f59e0b" strokeDasharray="4 4" />
                  <ReferenceLine y={92} stroke="#f43f5e" strokeDasharray="4 4" />
                  <Area
                    type="monotone"
                    dataKey="cpuPercent"
                    name="CPU %"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    fill="url(#cpuGradient)"
                  />
                  <Area
                    type="monotone"
                    dataKey="memoryPercent"
                    name="Memory %"
                    stroke="#a78bfa"
                    strokeWidth={2}
                    fill="url(#memGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </figure>

          <figure className="rounded-lg border border-slate-800/90 bg-slate-950/70 p-4">
            <figcaption className="mb-3 flex items-center justify-between text-xs font-medium text-slate-300">
              <span>P95 Latency (ms) &amp; Error Rate (%)</span>
              <span className="font-mono text-slate-400">Warn: 500ms / 3%</span>
            </figcaption>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="timeLabel"
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis yAxisId="left" stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[0, 'auto']}
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      color: '#f1f5f9',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#cbd5e1' }} />
                  <ReferenceLine yAxisId="left" y={500} stroke="#f59e0b" strokeDasharray="4 4" />
                  <ReferenceLine yAxisId="left" y={1000} stroke="#f43f5e" strokeDasharray="4 4" />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="latencyMs"
                    name="Latency (ms)"
                    stroke="#2dd4bf"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="errorRatePercent"
                    name="Error Rate (%)"
                    stroke="#fb7185"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </figure>
        </div>
      )}
    </section>
  );
}
