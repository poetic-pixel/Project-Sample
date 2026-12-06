import { Activity, Database, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { fetchHealth } from '../services/api';
import type { HealthData } from '../types';
import { SimulatedBadge } from './StatusBadge';

interface LayoutProps {
  children: ReactNode;
  announcement?: string;
}

export function Layout({ children, announcement }: LayoutProps) {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  const checkHealth = useCallback(async () => {
    setChecking(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthError(null);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : 'API unreachable');
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const interval = setInterval(() => {
      void checkHealth();
    }, 30000);
    return () => clearInterval(interval);
  }, [checkHealth]);

  const apiOnline = health !== null && !healthError;
  const dbConnected = health?.database === 'connected';
  const memoryFallback = apiOnline && !dbConnected && health?.storageMode === 'memory-fallback';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/40 bg-sky-950/60 text-sky-300">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-50">
                  Project Sentinel
                </span>
                <SimulatedBadge label="SIMULATED OPS" />
              </div>
              <p className="text-xs text-slate-400">
                TRIVORA 2026 &middot; Autonomous Operations Console
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <nav
              aria-label="Primary"
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/70 p-1"
            >
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `min-h-[36px] inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/80 border border-transparent'
                  }`
                }
              >
                Overview
              </NavLink>
              <NavLink
                to="/incidents"
                className={({ isActive }) =>
                  `min-h-[36px] inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/80 border border-transparent'
                  }`
                }
              >
                Incidents
              </NavLink>
            </nav>

            <div
              className="sentinel-card flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs"
              aria-label="System connectivity status"
            >
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  apiOnline ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    apiOnline ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                  aria-hidden="true"
                />
                {checking && !health ? 'API...' : apiOnline ? 'API OK' : 'API OFFLINE'}
              </span>
              <span className="text-slate-600" aria-hidden="true">
                |
              </span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  dbConnected
                    ? 'text-emerald-300'
                    : memoryFallback
                      ? 'text-sky-300'
                      : 'text-amber-300'
                }`}
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                {apiOnline
                  ? dbConnected
                    ? 'DB CONNECTED'
                    : memoryFallback
                      ? 'DEMO MEMORY'
                      : 'DB DISCONNECTED'
                  : 'DB UNKNOWN'}
              </span>
              <button
                type="button"
                onClick={() => void checkHealth()}
                disabled={checking}
                aria-label="Refresh health status"
                className="ml-1 inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </div>
      </header>

      {!apiOnline && !checking && (
        <div
          role="alert"
          className="border-b border-rose-500/40 bg-rose-950/70 px-4 py-2.5 text-sm text-rose-100"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
              <span>
                Backend API is offline or unreachable ({healthError}). Start the backend server and retry.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void checkHealth()}
              className="min-h-[32px] shrink-0 whitespace-nowrap rounded-md border border-rose-400/50 bg-rose-900/60 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-800"
            >
              Retry Health
            </button>
          </div>
        </div>
      )}

      {apiOnline && !dbConnected && (
        <div
          role={memoryFallback ? 'status' : 'alert'}
          className={
            memoryFallback
              ? 'border-b border-sky-500/30 bg-sky-950/50 px-4 py-2 text-sm text-sky-100'
              : 'border-b border-amber-500/40 bg-amber-950/70 px-4 py-2.5 text-sm text-amber-100'
          }
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <ShieldAlert
                className={`h-4 w-4 shrink-0 ${memoryFallback ? 'text-sky-300' : 'text-amber-300'}`}
                aria-hidden="true"
              />
              <span>
                {memoryFallback
                  ? 'Running with seeded in-memory demo storage (MongoDB disconnected). All dashboard features work live; changes reset on serverless cold starts.'
                  : 'API is running, but MongoDB Atlas is disconnected. Operational endpoints will return controlled 503 errors until MONGODB_URI connects.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void checkHealth()}
              className={
                memoryFallback
                  ? 'min-h-[32px] shrink-0 whitespace-nowrap rounded-md border border-sky-400/40 bg-sky-900/60 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-800'
                  : 'min-h-[32px] shrink-0 whitespace-nowrap rounded-md border border-amber-400/50 bg-amber-900/60 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800'
              }
            >
              Re-check DB
            </button>
          </div>
        </div>
      )}

      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement || ''}
      </div>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>

      <footer className="border-t border-slate-800/80 bg-slate-950 py-4 text-xs text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>
            Project Sentinel &middot; Controlled Simulation Environment (No real OS, server, or cloud actions)
          </span>
          <span className="font-mono text-slate-500">service: sentinel-demo-service</span>
        </div>
      </footer>
    </div>
  );
}
