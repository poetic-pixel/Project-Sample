import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { seedDatabaseIfEmpty } from './seed/seedData';

async function bootstrap(): Promise<void> {
  const connected = await connectDatabase();

  if (connected && env.NODE_ENV !== 'test') {
    try {
      const seedResult = await seedDatabaseIfEmpty();
      if (seedResult.seeded) {
        console.info(
          `[seed] Initialized empty DB with ${seedResult.metricsInserted} metric points and ${seedResult.incidentsInserted} sample incidents.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown seed error';
      console.error(`[seed] Auto-seed warning: ${msg}`);
    }
  }

  const app = createApp();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.info(`[server] Project Sentinel API listening on http://0.0.0.0:${env.PORT}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[server] Received ${signal}, shutting down gracefully...`);

    server.close(async () => {
      await disconnectDatabase();
      console.info('[server] HTTP server and database connections closed.');
      process.exit(0);
    });

    setTimeout(() => {
      console.error('[server] Forced shutdown after timeout.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
