import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

// Load backend/.env if present, then root .env without overriding process.env
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().trim().optional().default(''),
  CLIENT_ORIGIN: z.string().trim().optional().default('http://localhost:5173'),
  AI_BASE_URL: z.string().trim().optional().default('http://localhost:11434/v1'),
  AI_MODEL: z.string().trim().optional().default('llama3.2:3b'),
  AI_API_KEY: z.string().trim().optional().default(''),
  AI_TIMEOUT_MS: z.coerce.number().int().min(200).max(30000).default(2500),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment configuration validation failed');
}

export const env = parsed.data;

export function getAllowedOrigins(): string[] {
  const configured = env.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const vercelOrigins = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .map((host) => host?.trim())
    .filter((host): host is string => Boolean(host))
    .map((host) => (host.startsWith('http://') || host.startsWith('https://') ? host : `https://${host}`));

  if (env.NODE_ENV !== 'production') {
    const devDefaults = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'];
    return Array.from(new Set([...configured, ...vercelOrigins, ...devDefaults]));
  }

  return Array.from(new Set([...configured, ...vercelOrigins]));
}
