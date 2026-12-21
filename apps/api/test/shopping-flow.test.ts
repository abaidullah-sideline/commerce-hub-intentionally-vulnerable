import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SIGNATURE_HEADER, signPayload } from '../src/modules/payments/webhook.ts';
import { all, one } from '../src/platform/sql.ts';
import { ACCOUNTS, createTestApp, newAddress, signedIn, stockedVariant, type TestClient, type TestContext } from './harness.ts';

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestApp();
});

const reserved = (variantId: string) =>
  one<{ r: number }>(ctx.db, 'SELECT SUM(reserved) AS r FROM stock_levels WHERE variant_id = ?', variantId)?.r ?? 0;

async function checkout(c: TestClient, paymentToken: string, key = `key-${Math.random().toString(36).slice(2, 14)}xx`) {
  const destination = { address: newAddress() };
  const quote = await c.post('/api/checkout/quote', { destination, shippingMethod: 'standard' });
  expect(quote.status).toBe(200);
  return c.post(
    '/api/checkout',
    { destination, shippingMethod: 'standard', paymentToken, expectedTotalMinor: quote.body.quote.totalMinor },
    { 'Idempotency-Key': key },
  );
}

describe('catalogue browsing', () => {
  it('searches, filters by category subtree, and paginates', async () => {
    const all = await request(ctx.app).get('/api/catalog/products?pageSize=5');
    expect(all.status).toBe(200);
    expect(all.body.items).toHaveLength(5);
    const apparel = await request(ctx.app).get('/api/catalog/products?category=apparel&pageSize=48');
    expect(apparel.body.items.every((p: { categorySlug: string }) => ['tops', 'outerwear', 'accessories'].includes(p.categorySlug))).toBe(true);
    const sorted = await request(ctx.app).get('/api/catalog/products?sort=price_asc&pageSize=48');
    const prices = sorted.body.items.map((p: { fromPriceMinor: number }) => p.fromPriceMinor);
    expect(prices).toEqual([...prices].sort((a: number, b: number) => a - b));
  });

  it('treats LIKE wildcards in search text literally', async () => {
    const res = await request(ctx.app).get('/api/catalog/products?q=%25');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('hides draft and archived products from the storefront', async () => {
    const draft = one<{ slug: string }>(ctx.db, "SELECT slug FROM products WHERE status != 'active' LIMIT 1");
    expect(draft).toBeDefined();
    expect((await request(ctx.app).get(`/api/catalog/products/${draft?.slug}`)).status).toBe(404);
  });

  it('rejects invalid sort keys and slugs', async () => {
    expect((await request(ctx.app).get('/api/catalog/products?sort=name;drop')).status).toBe(400);
    expect((await request(ctx.app).get('/api/catalog/products/..%2Fetc')).status).toBe(400);
  });
});

describe('cart', () => {
  it('lets a guest build a cart that merges into the account on sign-in', async () => {
    const variant = stockedVariant(ctx.db);
    const c = ctx.client();
    const added = await c.post('/api/cart/lines', { variantId: variant.id, quantity: 2 });
    expect(added.status).toBe(201);
    expect(added.body.itemCount).toBe(2);
    await c.login(ACCOUNTS.shopper);
    const cart = await c.get('/api/cart');
    expect(cart.body.lines.find((l: { variantId: string }) => l.variantId === variant.id)?.quantity).toBe(2);
    expect(one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM carts WHERE session_key IS NOT NULL')?.n).toBe(0);
  });

  it('enforces stock and quantity limits', async () => {
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    const variant = stockedVariant(ctx.db);
    expect((await c.post('/api/cart/lines', { variantId: variant.id, quantity: 21 })).status).toBe(400);
    const low = one<{ id: string; a: number }>(
      ctx.db,
      `SELECT v.id, SUM(sl.on_hand - sl.reserved) AS a FROM variants v JOIN products p ON p.id = v.product_id JOIN stock_levels sl ON sl.variant_id = v.id
        WHERE v.status = 'active' AND p.status = 'active' GROUP BY v.id HAVING a BETWEEN 1 AND 19 LIMIT 1`,
    );
    if (low) {
      const res = await c.post('/api/cart/lines', { variantId: low.id, quantity: low.a + 1 });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    }
  });

  it('applies valid coupons and explains rejected ones', async () => {
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    const variant = stockedVariant(ctx.db);
    await c.post('/api/cart/lines', { variantId: variant.id, quantity: Math.max(1, Math.ceil(3001 / variant.priceMinor)) });
    const ok = await c.put('/api/cart/coupon', { code: 'welcome10' });
    expect(ok.status).toBe(200);
    expect(ok.body.couponCode).toBe('WELCOME10');
    expect(ok.body.quote.discountMinor).toBeGreaterThan(0);
    const expired = await c.put('/api/cart/coupon', { code: 'SPRINGFLASH' });
    expect(expired.status).toBe(400);
    expect(expired.body.error.message).toMatch(/expired/);
  });

  it('cannot modify lines in someone else’s cart', async () => {
    const variant = stockedVariant(ctx.db);
    const alice = await signedIn(ctx, ACCOUNTS.shopper);
    const added = await alice.post('/api/cart/lines', { variantId: variant.id, quantity: 1 });
    const lineId = added.body.lines[0].id as string;
    const guest = ctx.client();
    await guest.post('/api/cart/lines', { variantId: variant.id, quantity: 1 });
    expect((await guest.patch(`/api/cart/lines/${lineId}`, { quantity: 5 })).status).toBe(404);
    expect((await guest.del(`/api/cart/lines/${lineId}`)).status).toBe(404);
  });
});

describe('checkout', () => {
  it('places an approved order, reserves stock, clears the cart and notifies the customer', async () => {
    const variant = stockedVariant(ctx.db);
    const before = reserved(variant.id);
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    await c.post('/api/cart/lines', { variantId: variant.id, quantity: 2 });
    const res = await checkout(c, 'sim_card_approved');
    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({ status: 'paid', paymentStatus: 'authorized' });
    expect(reserved(variant.id)).toBe(before + 2);
    expect((await c.get('/api/cart')).body.lines).toHaveLength(0);
    const notes = await c.get('/api/account/notifications');
    expect(notes.body.items[0].subject).toMatch(/confirmed/);
    const emailJob = one<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM jobs WHERE type = 'notification.dispatch'");
    expect(emailJob?.n).toBeGreaterThan(0);
  });

  it('is idempotent per Idempotency-Key', async () => {
    const variant = stockedVariant(ctx.db);
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    await c.post('/api/cart/lines', { variantId: variant.id, quantity: 1 });
    const destination = { address: newAddress() };
    const quote = await c.post('/api/checkout/quote', { destination, shippingMethod: 'standard' });
    const body = { destination, shippingMethod: 'standard', paymentToken: 'sim_card_approved', expectedTotalMinor: quote.body.quote.totalMinor };
    const key = 'idem-key-0000000001';
    const first = await c.post('/api/checkout', body, { 'Idempotency-Key': key });
    const replay = await c.post('/api/checkout', body, { 'Idempotency-Key': key });
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.body.order.number).toBe(first.body.order.number);
    const mismatch = await c.post('/api/checkout', { ...body, shippingMethod: 'express' }, { 'Idempotency-Key': key });
    expect(mismatch.status).toBe(409);
    expect(one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM orders WHERE user_id = (SELECT id FROM users WHERE email = ?) AND placed_at = ?', ACCOUNTS.shopper, ctx.clock.now().toISOString())?.n).toBe(1);
  });

  it('rejects the order if the confirmed total no longer matches', async () => {
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    await c.post('/api/cart/lines', { variantId: stockedVariant(ctx.db).id, quantity: 1 });
    const res = await c.post(
      '/api/checkout',
      { destination: { address: newAddress() }, shippingMethod: 'standard', paymentToken: 'sim_card_approved', expectedTotalMinor: 1 },
      { 'Idempotency-Key': 'idem-key-mismatch-01' },
    );
    expect(res.status).toBe(409);
    expect(res.body.error.details.totalMinor).toBeGreaterThan(1);
  });

  it('requires an idempotency key and a signed-in customer', async () => {
    const guest = ctx.client();
    expect((await guest.post('/api/checkout', {})).status).toBe(401);
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    expect((await c.post('/api/checkout', {})).status).toBe(400);
  });

  it('cancels declined orders, releases stock and restores the cart', async () => {
    const variant = stockedVariant(ctx.db);
    const before = reserved(variant.id);
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    await c.post('/api/cart/lines', { variantId: variant.id, quantity: 3 });
    const res = await checkout(c, 'sim_card_declined');
    expect(res.status).toBe(402);
    expect(reserved(variant.id)).toBe(before);
    expect((await c.get('/api/cart')).body.itemCount).toBe(3);
    const order = await c.get(`/api/account/orders/${res.body.error.details.orderNumber}`);
    expect(order.body.order).toMatchObject({ status: 'cancelled', paymentStatus: 'failed' });
  });

  it('holds review payments until the provider notifies the outcome', async () => {
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    await c.post('/api/cart/lines', { variantId: stockedVariant(ctx.db).id, quantity: 1 });
    const res = await checkout(c, 'sim_card_review');
    expect(res.body.order.status).toBe('pending_payment');
    const job = one<{ run_at: string }>(ctx.db, "SELECT run_at FROM jobs WHERE type = 'payment.reconcile'");
    expect(new Date(job?.run_at ?? 0).getTime()).toBeGreaterThan(ctx.clock.now().getTime());

    const ref = one<{ provider_ref: string }>(ctx.db, "SELECT provider_ref FROM payments WHERE status = 'pending' ORDER BY created_at DESC LIMIT 1")?.provider_ref as string;
    const body = JSON.stringify({ id: 'evt_test_000001', type: 'authorization.approved', providerRef: ref });
    const t = Math.floor(ctx.clock.now().getTime() / 1000);
    const hook = await request(ctx.app)
      .post('/api/payments/simpay/webhook')
      .set('content-type', 'application/json')
      .set(SIGNATURE_HEADER, `t=${t},v1=${signPayload(ctx.config.paymentWebhookSecret, t, body)}`)
      .send(body);
    expect(hook.body.result).toBe('applied');
    const order = await c.get(`/api/account/orders/${res.body.order.number}`);
    expect(order.body.order.status).toBe('paid');
  });

  it('only ships to the customer’s own saved addresses', async () => {
    const other = one<{ id: string }>(ctx.db, "SELECT a.id FROM addresses a JOIN users u ON u.id = a.user_id WHERE u.email != ? LIMIT 1", ACCOUNTS.shopper);
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    await c.post('/api/cart/lines', { variantId: stockedVariant(ctx.db).id, quantity: 1 });
    const res = await c.post('/api/checkout/quote', { destination: { addressId: other?.id }, shippingMethod: 'standard' });
    expect(res.status).toBe(404);
  });

  // Requests interleave on one event loop (and one SQLite connection), so this checks the guarded
  // reservation update rather than true multi-process contention.
  it('never over-reserves when two customers compete for the last units', async () => {
    const level = one<{ variant_id: string; warehouse_id: string }>(
      ctx.db,
      `SELECT sl.variant_id, sl.warehouse_id FROM stock_levels sl JOIN variants v ON v.id = sl.variant_id JOIN products p ON p.id = v.product_id
        WHERE v.status = 'active' AND p.status = 'active' AND sl.on_hand >= 2 LIMIT 1`,
    );
    if (!level) return;
    ctx.db.prepare('UPDATE stock_levels SET reserved = 0, on_hand = 0 WHERE variant_id = ?').run(level.variant_id);
    ctx.db.prepare('UPDATE stock_levels SET on_hand = 2 WHERE variant_id = ? AND warehouse_id = ?').run(level.variant_id, level.warehouse_id);
    const a = await signedIn(ctx, ACCOUNTS.shopper);
    const reg = ctx.client();
    await reg.post('/api/auth/register', { email: 'racer@example.test', password: 'racing passphrase 1', fullName: 'Racer' });
    await a.post('/api/cart/lines', { variantId: level.variant_id, quantity: 2 });
    await reg.post('/api/cart/lines', { variantId: level.variant_id, quantity: 2 });
    const results = await Promise.all([checkout(a, 'sim_card_approved'), checkout(reg, 'sim_card_approved')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.error.code).toBe('INSUFFICIENT_STOCK');
    const totals = all<{ on_hand: number; reserved: number }>(ctx.db, 'SELECT on_hand, reserved FROM stock_levels WHERE variant_id = ?', level.variant_id);
    expect(totals.every((t) => t.reserved <= t.on_hand)).toBe(true);
  });
});

describe('order privacy', () => {
  it('does not reveal another customer’s order', async () => {
    const foreign = one<{ number: string }>(ctx.db, 'SELECT o.number FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email != ? LIMIT 1', ACCOUNTS.shopper);
    const c = await signedIn(ctx, ACCOUNTS.shopper);
    expect((await c.get(`/api/account/orders/${foreign?.number}`)).status).toBe(404);
    expect((await c.post(`/api/account/orders/${foreign?.number}/cancel`)).status).toBe(404);
  });

  it('cannot read or mark another user’s notifications', async () => {
    const other = one<{ id: string }>(ctx.db, "SELECT id FROM notifications WHERE user_id != (SELECT id FROM users WHERE email = ?) AND user_id IS NOT NULL LIMIT 1", ACCOUNTS.shopper);
    const c = await signedIn(ctx, ACCOUNTS.support);
    if (other) expect((await c.post(`/api/account/notifications/${other.id}/read`)).status).toBe(404);
  });
});
