import { connectDatabase, disconnectDatabase } from '../config/database';
import { seedDatabaseIfEmpty } from './seedData';

async function main(): Promise<void> {
  const connected = await connectDatabase();
  if (!connected) {
    console.error('[seed] Cannot seed database because MongoDB connection failed.');
    process.exitCode = 1;
    return;
  }

  try {
    const result = await seedDatabaseIfEmpty();
    if (result.seeded) {
      console.info(
        `[seed] Seeded ${result.metricsInserted} simulated metric snapshots, ${result.incidentsInserted} incidents, and ${result.recoveriesInserted} recovery record.`
      );
    } else {
      console.info('[seed] Database already contains data; skipping seed (idempotent).');
    }
  } finally {
    await disconnectDatabase();
  }
}

void main();
