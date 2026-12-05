import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  OctagonAlert,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { IncidentStatus, Severity } from '../types';

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    healthy: 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40',
    warning: 'bg-amber-950/70 text-amber-300 border-amber-500/40',
    critical: 'bg-rose-950/80 text-rose-200 border-rose-500/50',
  };

  const labels: Record<Severity, string> = {
    healthy: 'HEALTHY',
    warning: 'WARNING',
    critical: 'CRITICAL',
  };

  const Icon =
    severity === 'healthy'
      ? CheckCircle2
      : severity === 'warning'
        ? AlertTriangle
        : OctagonAlert;

  return (
    <span
      className={`sentinel-badge inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${styles[severity]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{labels[severity]}</span>
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const styles: Record<IncidentStatus, string> = {
    open: 'bg-rose-950/60 text-rose-200 border-rose-500/40',
    investigating: 'bg-sky-950/70 text-sky-200 border-sky-500/40',
    resolved: 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40',
  };

  const labels: Record<IncidentStatus, string> = {
    open: 'OPEN',
    investigating: 'INVESTIGATING',
    resolved: 'RESOLVED',
  };

  const Icon =
    status === 'open' ? Clock : status === 'investigating' ? Search : CheckCircle2;

  return (
    <span
      className={`sentinel-badge inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium tracking-wide ${styles[status]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{labels[status]}</span>
    </span>
  );
}

export function SimulatedBadge({ label = 'SIMULATED ONLY' }: { label?: string }) {
  return (
    <span className="sentinel-badge inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-950/70 px-2 py-0.5 text-xs font-semibold tracking-wide text-cyan-200">
      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
