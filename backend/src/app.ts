import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { isDatabaseConnected } from './config/database';
import { getAllowedOrigins, getDefaultAnalyzerConfig } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { createApiRouter } from './routes/apiRoutes';
import type { AnalyzerConfig } from './services/analysis/analyzer';
import { createAdaptiveSentinelStore } from './services/persistence/inMemorySentinelStore';
import { mongoSentinelStore } from './services/persistence/mongoSentinelStore';
import type { SentinelStore } from './services/persistence/sentinelStore';
import type { StorageMode } from './types';

export interface CreateAppOptions {
  store?: SentinelStore;
  isDatabaseConnected?: () => boolean;
  useMemoryFallback?: boolean;
  analyzerConfig?: AnalyzerConfig;
  beforeRoutes?: (app: Express) => void;
}

function isSameOriginRequest(origin: string, hostHeader: string | string[] | undefined): boolean {
  const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  if (!rawHost) return false;
  try {
    const parsedOrigin = new URL(origin);
    const requestHost = rawHost.split(',')[0].trim().toLowerCase();
    return parsedOrigin.host.toLowerCase() === requestHost;
  } catch {
    return false;
  }
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.use(helmet());
  app.use(
    cors((req, callback) => {
      const originHeader = req.headers.origin;
      const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;

      // Allow non-browser / same-origin requests (including Vercel Services proxy host)
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        isSameOriginRequest(origin, req.headers['x-forwarded-host'] ?? req.headers.host)
      ) {
        callback(null, { origin: true, credentials: false });
        return;
      }

      callback(new Error('Origin not allowed by CORS policy'));
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  options.beforeRoutes?.(app);

  const checkDbConnected = options.isDatabaseConnected ?? isDatabaseConnected;
  const useMemoryFallback =
    options.useMemoryFallback ?? (!options.store && !options.isDatabaseConnected);
  const store =
    options.store ??
    (useMemoryFallback ? createAdaptiveSentinelStore(checkDbConnected) : mongoSentinelStore);
  const isStoreAvailable = useMemoryFallback ? () => true : checkDbConnected;
  const getStorageMode = useMemoryFallback
    ? (): StorageMode => (checkDbConnected() ? 'mongodb' : 'memory-fallback')
    : undefined;

  const apiRouter = createApiRouter({
    store,
    isDatabaseConnected: checkDbConnected,
    isStoreAvailable,
    getStorageMode,
    analyzerConfig: options.analyzerConfig ?? getDefaultAnalyzerConfig(),
  });

  app.use('/api', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
