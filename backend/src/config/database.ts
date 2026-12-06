import mongoose from 'mongoose';
import { env } from './env';

const CONNECT_FAILURE_COOLDOWN_MS = 30000;

let connectionPromise: Promise<boolean> | null = null;
let lastFailureAt = 0;

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export async function connectDatabase(uriOverride?: string): Promise<boolean> {
  const uri = (uriOverride ?? env.MONGODB_URI).trim();

  if (!uri) {
    return false;
  }

  if (isDatabaseConnected()) {
    return true;
  }

  if (!uriOverride && lastFailureAt > 0 && Date.now() - lastFailureAt < CONNECT_FAILURE_COOLDOWN_MS) {
    return false;
  }

  if (!uriOverride && connectionPromise) {
    return connectionPromise;
  }

  const attempt = (async () => {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 3000,
        maxPoolSize: 10,
      });
      lastFailureAt = 0;
      console.info('[db] Connected to MongoDB.');
      return true;
    } catch (err) {
      if (!uriOverride) {
        lastFailureAt = Date.now();
      }
      const message = err instanceof Error ? err.message : 'Unknown connection error';
      console.error(`[db] MongoDB connection failed: ${message}`);
      return false;
    } finally {
      if (!uriOverride) {
        connectionPromise = null;
      }
    }
  })();

  if (!uriOverride) {
    connectionPromise = attempt;
  }

  return attempt;
}

export async function disconnectDatabase(): Promise<void> {
  connectionPromise = null;
  lastFailureAt = 0;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
