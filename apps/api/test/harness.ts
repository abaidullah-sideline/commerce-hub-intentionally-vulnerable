import type { DatabaseSync } from 'node:sqlite';
import request, { type Response } from 'supertest';
import { migrate, openDatabase, seedDatabase } from '@commerce-hub/db';
import { createApp, type App } from '../src/app.ts';
import { loadConfig, type AppConfig } from '../src/config.ts';
import { SimulatedPaymentGateway } from '../src/adapters/payment-gateway.ts';
import { FixedClock } from '../src/platform/clock.ts';
import { createLogger } from '../src/platform/logger.ts';
import { one } from '../src/platform/sql.ts';

/** Synthetic password shared by the seeded demo accounts in tests only. */
export const DEMO_PASSWORD = 'synthetic test passphrase';
export const START = '2026-06-30T12:00:00.000Z';
export const FAST_HASH = { logN: 10, r: 8, p: 1 };

export const ACCOUNTS = {
  shopper: 'shopper@commerce-hub.test',
  support: 'support@commerce-hub.test',
  merch: 'merch@commerce-hub.test',
  ops: 'ops@commerce-hub.test',
} as const;

export interface TestContext extends App {
  db: DatabaseSync;
  clock: FixedClock;
  config: AppConfig;
  client: () => TestClient;
}

export async function createTestApp(env: Record<string, string> = {}): Promise<TestContext> {
  const clock = new FixedClock(START);
  const db = openDatabase(':memory:');
  migrate(db);
  await seedDatabase(db, { seed: 42, now: new Date(START), customers: 12, orders: 40, demoPassword: DEMO_PASSWORD, hashParams: FAST_HASH });
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', PASSWORD_HASH_LOG_N: String(FAST_HASH.logN), ...env });
  const app = createApp({ db, config, logger: createLogger('silent'), clock, payments: new SimulatedPaymentGateway() });
  return { ...app, db, clock, config, client: () => new TestClient(app.app, config) };
}

/**
 * Minimal browser-like client: keeps cookies between requests and echoes
 * the CSRF cookie in the X-CSRF-Token header, as the web front end does.
 */
export class TestClient {
  readonly cookies = new Map<string, string>();
  private readonly app: App['app'];
  private readonly config: AppConfig;

  constructor(app: App['app'], config: AppConfig) {
    this.app = app;
    this.config = config;
  }

  async send(method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    let req = request(this.app)[method](path);
    if (this.cookies.size > 0) req = req.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    const csrf = this.cookies.get(this.config.cookies.csrf);
    if (csrf && method !== 'get') req = req.set('X-CSRF-Token', csrf);
    for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
    const res = body !== undefined ? await req.send(body as object) : await req;
    this.capture(res);
    return res;
  }

  private capture(res: Response) {
    const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
    for (const c of raw ?? []) {
      const [pair] = c.split(';');
      const index = (pair ?? '').indexOf('=');
      const name = (pair ?? '').slice(0, index);
      const value = (pair ?? '').slice(index + 1);
      if (value === '' || /Max-Age=0/.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  get = (path: string, headers?: Record<string, string>) => this.send('get', path, undefined, headers);
  post = (path: string, body?: unknown, headers?: Record<string, string>) => this.send('post', path, body ?? {}, headers);
  patch = (path: string, body: unknown) => this.send('patch', path, body);
  put = (path: string, body: unknown) => this.send('put', path, body);
  del = (path: string) => this.send('delete', path);

  async login(email: string, password = DEMO_PASSWORD): Promise<Response> {
    const res = await this.post('/api/auth/login', { email, password });
    if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    return res;
  }
}

export async function signedIn(ctx: TestContext, email: string): Promise<TestClient> {
  const c = ctx.client();
  await c.login(email);
  return c;
}

/** A purchasable variant with plenty of available stock. */
export function stockedVariant(db: DatabaseSync, minimum = 10, offset = 0): { id: string; priceMinor: number } {
  const row = one<{ id: string; price_minor: number }>(
    db,
    `SELECT v.id, v.price_minor FROM variants v JOIN products p ON p.id = v.product_id
      WHERE v.status = 'active' AND p.status = 'active' AND p.is_final_sale = 0
        AND (SELECT MAX(on_hand - reserved) FROM stock_levels WHERE variant_id = v.id) >= ?
      ORDER BY v.id LIMIT 1 OFFSET ?`,
    minimum,
    offset,
  );
  if (!row) throw new Error('no stocked variant in seed data');
  return { id: row.id, priceMinor: row.price_minor };
}

export function newAddress() {
  return { recipientName: 'Test Recipient', line1: '12 Alder Street', city: 'Lumen Falls', region: 'NR', postalCode: '10001' };
}
