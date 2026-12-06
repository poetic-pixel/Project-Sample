import type { NextFunction, Request, Response } from 'express';
import { createApp } from './app';
import { connectDatabase } from './config/database';
import { env } from './config/env';
import { seedDatabaseIfEmpty } from './seed/seedData';

let hasSeeded = false;
let seedPromise: Promise<void> | null = null;

/**
 * Idempotently seeds empty MongoDB collections once per warm serverless instance.
 */
async function ensureSeededOnce(): Promise<void> {
  if (hasSeeded || env.NODE_ENV === 'test') {
    return;
  }

  if (!seedPromise) {
    seedPromise = seedDatabaseIfEmpty()
      .then((seedResult) => {
        hasSeeded = true;
        if (seedResult.seeded) {
          console.info(
            `[seed] Initialized empty DB with ${seedResult.metricsInserted} metric points and ${seedResult.incidentsInserted} sample incidents.`
          );
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Unknown seed error';
        console.error(`[seed] Auto-seed warning: ${msg}`);
      })
      .finally(() => {
        seedPromise = null;
      });
  }

  await seedPromise;
}

const app = createApp({
  beforeRoutes: (expressApp) => {
    expressApp.use(async (_req: Request, _res: Response, next: NextFunction) => {
      try {
        const connected = await connectDatabase();
        if (connected) {
          await ensureSeededOnce();
        }
        next();
      } catch (err) {
        next(err);
      }
    });
  },
});

export default app;
