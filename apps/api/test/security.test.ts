import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.ts';
import { SIGNATURE_HEADER, signPayload, verifySignature } from '../src/modules/payments/webhook.ts';
import { parseCookies, serializeCookie } from '../src/platform/cookies.ts';
import { one } from '../src/platform/sql.ts';
import { ACCOUNTS, createTestApp, DEMO_PASSWORD, type TestContext } from './harness.ts';

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestApp();
});

describe('configuration', () => {
  it('refuses to bind to non-loopback interfaces by default', () => {
    expect(() => loadConfig({ API_HOST: '0.0.0.0' })).toThrow(ConfigError);
    expect(loadConfig({ API_HOST: '0.0.0.0', ALLOW_NON_LOOPBACK_BIND: 'true' }).host).toBe('0.0.0.0');
  });

  it('requires an explicit webhook secret and https origins in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://shop.example.test' })).toThrow(/PAYMENT_WEBHOOK_SECRET/);
    const secret = 'x'.repeat(40);
    expect(() => loadConfig({ NODE_ENV: 'production', PAYMENT_WEBHOOK_SECRET: secret })).toThrow(/https/);
    const prod = loadConfig({ NODE_ENV: 'production', PAYMENT_WEBHOOK_SECRET: secret, ALLOWED_ORIGINS: 'https://shop.example.test' });
    expect(prod.cookies).toEqual({ session: '__Host-ch_session', csrf: '__Host-ch_csrf', secure: true });
  });

  it('keeps secure cookie names consistent with SECURE_COOKIES and refuses to disable them in production', () => {
    expect(loadConfig({}).cookies).toEqual({ session: 'ch_session', csrf: 'ch_csrf', secure: false });
    expect(loadConfig({ SECURE_COOKIES: 'true' }).cookies).toEqual({ session: '__Host-ch_session', csrf: '__Host-ch_csrf', secure: true });
    const prodEnv = { NODE_ENV: 'production', PAYMENT_WEBHOOK_SECRET: 'y'.repeat(40), ALLOWED_ORIGINS: 'https://shop.example.test' } as const;
    expect(() => loadConfig({ ...prodEnv, SECURE_COOKIES: 'false' })).toThrow(/SECURE_COOKIES/);
  });

  it('generates a distinct ephemeral webhook secret outside production', () => {
    expect(loadConfig({}).paymentWebhookSecret).not.toBe(loadConfig({}).paymentWebhookSecret);
  });

  it('rejects malformed origins', () => {
    expect(() => loadConfig({ ALLOWED_ORIGINS: 'http://localhost:3000/path' })).toThrow(/bare origins/);
  });
});

describe('cookies', () => {
  it('parses and serialises safely', () => {
    expect(parseCookies('a=1; b=2; a=3').get('a')).toBe('1');
    expect(serializeCookie('s', 'abc', { httpOnly: true, secure: true, maxAgeSeconds: 10 })).toBe('s=abc; Path=/; Max-Age=10; HttpOnly; Secure; SameSite=Lax');
    expect(() => serializeCookie('s', 'a;b')).toThrow();
  });
});

describe('HTTP hardening', () => {
  it('sets security headers and hides the framework', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('returns JSON errors without internals', async () => {
    const notFound = await request(ctx.app).get('/api/nope');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('NOT_FOUND');
    const malformed = await request(ctx.app).post('/api/auth/login').set('content-type', 'application/json').send('{"email":');
    expect(malformed.status).toBe(400);
    expect(JSON.stringify(malformed.body)).not.toMatch(/at .*\.ts/);
  });

  it('rejects oversized bodies', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ email: 'a@b.test', password: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
  });

  it('does not accept array or nested query parameters as scalars', async () => {
    const res = await request(ctx.app).get('/api/catalog/products?q=a&q=b');
    expect(res.status).toBe(400);
  });
});

describe('sessions and CSRF', () => {
  it('issues HttpOnly session cookies and a separate readable CSRF cookie', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ email: ACCOUNTS.shopper, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    const session = cookies.find((c) => c.startsWith('ch_session='));
    const csrf = cookies.find((c) => c.startsWith('ch_csrf='));
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/SameSite=Lax/);
    expect(csrf).not.toMatch(/HttpOnly/);
  });

  it('stores only a hash of the session token', async () => {
    const c = ctx.client();
    await c.login(ACCOUNTS.shopper);
    const token = c.cookies.get('ch_session') as string;
    expect(one(ctx.db, 'SELECT 1 AS x FROM sessions WHERE id_hash = ?', token)).toBeUndefined();
  });

  it('rotates the session on login (no fixation)', async () => {
    const c = ctx.client();
    await c.get('/api/cart');
    await c.post('/api/cart/lines', { variantId: 'var_seed000001', quantity: 1 });
    const guestToken = c.cookies.get('ch_session');
    await c.login(ACCOUNTS.shopper);
    expect(c.cookies.get('ch_session')).not.toBe(guestToken);
    const stale = await request(ctx.app).get('/api/auth/me').set('Cookie', `ch_session=${guestToken}`);
    expect(stale.body.user).toBeNull();
  });

  it('requires the CSRF token for state changes on an existing session', async () => {
    const c = ctx.client();
    await c.login(ACCOUNTS.shopper);
    const cookie = `ch_session=${c.cookies.get('ch_session')}`;
    const missing = await request(ctx.app).patch('/api/account/profile').set('Cookie', cookie).send({ fullName: 'X' });
    expect(missing.status).toBe(403);
    const wrong = await request(ctx.app).patch('/api/account/profile').set('Cookie', cookie).set('X-CSRF-Token', 'nope').send({ fullName: 'X' });
    expect(wrong.status).toBe(403);
    const ok = await c.patch('/api/account/profile', { fullName: 'Demo Shopper Renamed' });
    expect(ok.status).toBe(200);
  });

  it('rejects foreign origins and non-JSON bodies', async () => {
    const foreign = await request(ctx.app).post('/api/auth/login').set('Origin', 'https://attacker.example').send({ email: ACCOUNTS.shopper, password: DEMO_PASSWORD });
    expect(foreign.status).toBe(403);
    const form = await request(ctx.app).post('/api/auth/login').type('form').send('email=a&password=b');
    expect(form.status).toBe(400);
    const allowed = await request(ctx.app).post('/api/auth/login').set('Origin', 'http://localhost:3000').send({ email: ACCOUNTS.shopper, password: DEMO_PASSWORD });
    expect(allowed.status).toBe(200);
  });

  it('logs out by deleting the server-side session', async () => {
    const c = ctx.client();
    await c.login(ACCOUNTS.shopper);
    const token = c.cookies.get('ch_session');
    expect((await c.post('/api/auth/logout')).status).toBe(204);
    const reuse = await request(ctx.app).get('/api/auth/me').set('Cookie', `ch_session=${token}`);
    expect(reuse.body.user).toBeNull();
  });

  it('expires idle sessions', async () => {
    const c = ctx.client();
    await c.login(ACCOUNTS.shopper);
    ctx.clock.advance(ctx.config.sessionIdleMs + 1000);
    expect((await c.get('/api/auth/me')).body.user).toBeNull();
  });

  it('revokes other sessions after a password change', async () => {
    const laptop = ctx.client();
    const phone = ctx.client();
    await laptop.login(ACCOUNTS.shopper);
    await phone.login(ACCOUNTS.shopper);
    const changed = await laptop.post('/api/account/password', { currentPassword: DEMO_PASSWORD, newPassword: 'a brand new passphrase' });
    expect(changed.status).toBe(204);
    expect((await phone.get('/api/auth/me')).body.user).toBeNull();
    expect((await laptop.get('/api/auth/me')).body.user.email).toBe(ACCOUNTS.shopper);
  });
});

describe('authentication', () => {
  it('returns the same error for unknown accounts and wrong passwords', async () => {
    const unknown = await request(ctx.app).post('/api/auth/login').send({ email: 'nobody@example.test', password: 'whatever it is' });
    const wrong = await request(ctx.app).post('/api/auth/login').send({ email: ACCOUNTS.shopper, password: 'not the password' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('locks an account after repeated failures, even for the right password', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(ctx.app).post('/api/auth/login').send({ email: ACCOUNTS.support, password: `wrong-${i}-password` });
    }
    const locked = await request(ctx.app).post('/api/auth/login').send({ email: ACCOUNTS.support, password: DEMO_PASSWORD });
    expect(locked.status).toBe(401);
    ctx.clock.advance(16 * 60 * 1000);
    const unlocked = await request(ctx.app).post('/api/auth/login').send({ email: ACCOUNTS.support, password: DEMO_PASSWORD });
    expect(unlocked.status).toBe(200);
  });

  it('rate-limits login attempts per client and email', async () => {
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      last = (await request(ctx.app).post('/api/auth/login').send({ email: 'someone@example.test', password: 'attempt number x' })).status;
    }
    expect(last).toBe(429);
  });

  it('enforces the password policy and unique emails on registration', async () => {
    const weak = await request(ctx.app).post('/api/auth/register').send({ email: 'new@example.test', password: 'short', fullName: 'New Person' });
    expect(weak.status).toBe(400);
    const dupe = await request(ctx.app).post('/api/auth/register').send({ email: 'SHOPPER@commerce-hub.test', password: 'a long enough passphrase', fullName: 'Dup' });
    expect(dupe.status).toBe(409);
    const ok = await request(ctx.app).post('/api/auth/register').send({ email: 'New@Example.test', password: 'a long enough passphrase', fullName: 'New Person' });
    expect(ok.status).toBe(201);
    expect(ok.body.user).toMatchObject({ email: 'new@example.test', role: 'customer' });
  });

  it('ignores client attempts to choose a role at registration', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/register')
      .send({ email: 'sneaky@example.test', password: 'a long enough passphrase', fullName: 'Sneaky', role: 'ops_admin' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('customer');
  });
});

describe('payment webhook signatures', () => {
  const secret = 's'.repeat(32);
  const body = JSON.stringify({ id: 'evt_00000001', type: 'authorization.approved', providerRef: 'simpay_abcdef' });

  it('verifies a correct signature within the tolerance window', () => {
    const t = 1_800_000_000;
    expect(verifySignature(secret, `t=${t},v1=${signPayload(secret, t, body)}`, body, t + 10)).toBe(true);
  });

  it('rejects tampering, stale timestamps and malformed headers', () => {
    const t = 1_800_000_000;
    const sig = signPayload(secret, t, body);
    expect(verifySignature(secret, `t=${t},v1=${sig}`, body.replace('approved', 'declined'), t)).toBe(false);
    expect(verifySignature(secret, `t=${t},v1=${sig}`, body, t + 301)).toBe(false);
    expect(verifySignature('other'.repeat(8), `t=${t},v1=${sig}`, body, t)).toBe(false);
    expect(verifySignature(secret, undefined, body, t)).toBe(false);
    expect(verifySignature(secret, 'garbage', body, t)).toBe(false);
  });

  it('rejects unsigned webhook calls over HTTP', async () => {
    const res = await request(ctx.app).post('/api/payments/simpay/webhook').set('content-type', 'application/json').send(body);
    expect(res.status).toBe(401);
    const signed = await request(ctx.app)
      .post('/api/payments/simpay/webhook')
      .set('content-type', 'application/json')
      .set(SIGNATURE_HEADER, `t=${Math.floor(ctx.clock.now().getTime() / 1000)},v1=${signPayload(ctx.config.paymentWebhookSecret, Math.floor(ctx.clock.now().getTime() / 1000), body)}`)
      .send(body);
    expect(signed.status).toBe(200);
    expect(signed.body.result).toBe('ignored');
  });
});
