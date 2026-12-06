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
  AI_BASE_URL: z.string().trim().optional().default(''),
  AI_MODEL: z.string().trim().optional().default('gemini-2.5-flash'),
  AI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().trim().optional().default(''),
  AI_GATEWAY_API_KEY: z.string().trim().optional().default(''),
  AI_TIMEOUT_MS: z.coerce.number().int().min(200).max(30000).default(6000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment configuration validation failed');
}

export const env = parsed.data;

export function getDefaultAnalyzerConfig(): {
  baseUrl?: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
} {
  const directGeminiKey =
    env.AI_API_KEY || env.GEMINI_API_KEY || env.GOOGLE_GENERATIVE_AI_API_KEY;
  const gatewayKey =
    env.AI_GATEWAY_API_KEY ||
    (process.env.VERCEL === '1' ? process.env.VERCEL_OIDC_TOKEN?.trim() : '') ||
    '';

  if (env.AI_BASE_URL) {
    const isGateway = env.AI_BASE_URL.includes('ai-gateway.vercel.sh');
    const resolvedModel =
      isGateway && !env.AI_MODEL.includes('/') ? `google/${env.AI_MODEL}` : env.AI_MODEL;
    return {
      baseUrl: env.AI_BASE_URL,
      model: resolvedModel,
      apiKey: isGateway ? gatewayKey || directGeminiKey || undefined : directGeminiKey || undefined,
      timeoutMs: env.AI_TIMEOUT_MS,
    };
  }

  if (directGeminiKey) {
    return {
      model: env.AI_MODEL || 'gemini-2.5-flash',
      apiKey: directGeminiKey,
      timeoutMs: env.AI_TIMEOUT_MS,
    };
  }

  if (gatewayKey) {
    const gatewayModel = env.AI_MODEL.includes('/') ? env.AI_MODEL : `google/${env.AI_MODEL}`;
    return {
      baseUrl: 'https://ai-gateway.vercel.sh/v1',
      model: gatewayModel,
      apiKey: gatewayKey,
      timeoutMs: env.AI_TIMEOUT_MS,
    };
  }

  return {
    model: env.AI_MODEL || 'gemini-2.5-flash',
    timeoutMs: env.AI_TIMEOUT_MS,
  };
}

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
