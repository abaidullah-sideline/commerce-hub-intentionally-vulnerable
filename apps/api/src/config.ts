import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { sessionCookieNames, secureCookiesEnabled } from '@commerce-hub/contracts';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

const boolean = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_PATH: z.string().min(1).optional(),
  /** Comma-separated list of browser origins allowed to make state-changing requests. */
  ALLOWED_ORIGINS: z.string().default('http://127.0.0.1:3000,http://localhost:3000'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(60 * 24 * 30).default(60 * 24),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(24 * 14),
  /** Shared secret for verifying simulated payment-provider notifications. */
  PAYMENT_WEBHOOK_SECRET: z.string().min(32).optional(),
  PASSWORD_HASH_LOG_N: z.coerce.number().int().min(10).max(20).default(15),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Secure, `__Host-` session cookies; defaults to on in production and cannot be turned off there. */
  SECURE_COOKIES: boolean.optional(),
  /** Opt-in escape hatch for binding to a non-loopback interface (not recommended). */
  ALLOW_NON_LOOPBACK_BIND: boolean.default(false),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  databasePath: string | undefined;
  allowedOrigins: string[];
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
  paymentWebhookSecret: string;
  passwordHashParams: { logN: number; r: number; p: number };
  logLevel: string;
  cookies: { session: string; csrf: string; secure: boolean };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Builds validated configuration from environment variables. Fails fast on
 * unsafe combinations instead of silently falling back: production requires
 * an explicit webhook secret, and the API binds to loopback unless binding
 * elsewhere is explicitly allowed.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`invalid configuration: ${problems}`);
  }
  const e = parsed.data;
  const production = e.NODE_ENV === 'production';

  if (!LOOPBACK_HOSTS.has(e.API_HOST) && !e.ALLOW_NON_LOOPBACK_BIND) {
    throw new ConfigError(`API_HOST ${e.API_HOST} is not a loopback address; set ALLOW_NON_LOOPBACK_BIND=true to override`);
  }
  const secureCookies = secureCookiesEnabled(env);
  if (production && !secureCookies) {
    throw new ConfigError('SECURE_COOKIES cannot be disabled in production');
  }
  if (production && !e.PAYMENT_WEBHOOK_SECRET) {
    throw new ConfigError('PAYMENT_WEBHOOK_SECRET is required in production');
  }

  const allowedOrigins = e.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  for (const origin of allowedOrigins) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new ConfigError(`ALLOWED_ORIGINS contains an invalid URL: ${origin}`);
    }
    if (url.origin !== origin) throw new ConfigError(`ALLOWED_ORIGINS entries must be bare origins: ${origin}`);
    if (production && url.protocol !== 'https:') throw new ConfigError('production origins must use https');
  }

  return {
    env: e.NODE_ENV,
    host: e.API_HOST,
    port: e.API_PORT,
    databasePath: e.DATABASE_PATH,
    allowedOrigins,
    sessionIdleMs: e.SESSION_IDLE_MINUTES * 60 * 1000,
    sessionAbsoluteMs: e.SESSION_ABSOLUTE_HOURS * 60 * 60 * 1000,
    // Outside production an ephemeral random secret is generated per process, so no default value exists anywhere.
    paymentWebhookSecret: e.PAYMENT_WEBHOOK_SECRET ?? randomBytes(32).toString('base64url'),
    passwordHashParams: { logN: e.PASSWORD_HASH_LOG_N, r: 8, p: 1 },
    logLevel: e.LOG_LEVEL,
    cookies: { ...sessionCookieNames(secureCookies), secure: secureCookies },
  };
}
