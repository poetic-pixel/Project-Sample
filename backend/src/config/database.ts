import mongoose from 'mongoose';
import { env } from './env';

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export async function connectDatabase(uriOverride?: string): Promise<boolean> {
  const uri = (uriOverride ?? env.MONGODB_URI).trim();

  if (!uri) {
    console.warn('[db] MONGODB_URI is not configured; running in disconnected state.');
    return false;
  }

  if (isDatabaseConnected()) {
    return true;
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    console.info('[db] Connected to MongoDB.');
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown connection error';
    console.error(`[db] MongoDB connection failed: ${message}`);
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
