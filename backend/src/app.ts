import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { isDatabaseConnected } from './config/database';
import { env, getAllowedOrigins } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { createApiRouter } from './routes/apiRoutes';
import type { AnalyzerConfig } from './services/analysis/analyzer';
import { mongoSentinelStore } from './services/persistence/mongoSentinelStore';
import type { SentinelStore } from './services/persistence/sentinelStore';

export interface CreateAppOptions {
  store?: SentinelStore;
  isDatabaseConnected?: () => boolean;
  analyzerConfig?: AnalyzerConfig;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser / same-origin requests with no Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS policy'));
      },
      credentials: false,
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  const apiRouter = createApiRouter({
    store: options.store ?? mongoSentinelStore,
    isDatabaseConnected: options.isDatabaseConnected ?? isDatabaseConnected,
    analyzerConfig: options.analyzerConfig ?? {
      baseUrl: env.AI_BASE_URL,
      model: env.AI_MODEL,
      apiKey: env.AI_API_KEY,
      timeoutMs: env.AI_TIMEOUT_MS,
    },
  });

  app.use('/api', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
