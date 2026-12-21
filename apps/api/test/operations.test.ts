import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, one } from '../src/platform/sql.ts';
import { ACCOUNTS, createTestApp, newAddress, signedIn, stockedVariant, type TestClient, type TestContext } from './harness.ts';

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestApp();
});

async function placePaidOrder(c: TestClient, quantity = 2) {
  const variant = stockedVariant(ctx.db);
  await c.post('/api/cart/lines', { variantId: variant.id, quantity });
  const destination = { address: newAddress() };
  const quote = await c.post('/api/checkout/quote', { destination, shippingMethod: 'express' });
  const res = await c.post(
    '/api/checkout',
    { destination, shippingMethod: 'express', paymentToken: 'sim_card_approved', expectedTotalMinor: quote.body.quote.totalMinor },
    { 'Idempotency-Key': `ops-${Math.random().toString(36).slice(2)}-key` },
  );
  expect(res.status).toBe(201);
  return { number: res.body.order.number as string, variantId: variant.id };
}

const stock = (variantId: string) =>
  one<{ on_hand: number; reserved: number }>(ctx.db, 'SELECT SUM(on_hand) AS on_hand, SUM(reserved) AS reserved FROM stock_levels WHERE variant_id = ?', variantId) as {
    on_hand: number;
    reserved: number;
  };

describe('authorisation matrix', () => {
  const endpoints: { method: 'get' | 'post' | 'patch'; path: string; allowed: string[] }[] = [
    { method: 'get', path: '/api/admin/dashboard', allowed: ['support', 'merch', 'ops'] },
    { method: 'get', path: '/api/admin/products', allowed: ['merch', 'ops'] },
    { method: 'get', path: '/api/admin/promotions', allowed: ['merch', 'ops'] },
    { method: 'get', path: '/api/admin/inventory', allowed: ['merch', 'ops'] },
    { method: 'post', path: '/api/admin/inventory/adjustments', allowed: ['ops'] },
    { method: 'get', path: '/api/admin/orders', allowed: ['support', 'ops'] },
    { method: 'get', path: '/api/admin/returns', allowed: ['support', 'ops'] },
    { method: 'get', path: '/api/admin/customers', allowed: ['support', 'ops'] },
    { method: 'get', path: '/api/admin/users', allowed: ['ops'] },
    { method: 'get', path: '/api/admin/outbox', allowed: ['support', 'ops'] },
    { method: 'get', path: '/api/admin/reports/inventory-valuation', allowed: ['merch', 'ops'] },
  ];

  it('anonymous callers get 401 everywhere in the back office', async () => {
    for (const e of endpoints) {
      const res = await request(ctx.app)[e.method](e.path).send(e.method === 'get' ? undefined : {});
      expect(res.status, `${e.method} ${e.path}`).toBe(401);
    }
  });

  it('each role reaches exactly the endpoints it is permitted', async () => {
    const roles = { shopper: ACCOUNTS.shopper, support: ACCOUNTS.support, merch: ACCOUNTS.merch, ops: ACCOUNTS.ops };
    for (const [role, email] of Object.entries(roles)) {
      const c = await signedIn(ctx, email);
      for (const e of endpoints) {
        const res = await c.send(e.method, e.path, e.method === 'get' ? undefined : {});
        if (e.allowed.includes(role)) {
          // Allowed: success, or a validation error for an empty body - never an auth failure.
          expect([200, 400], `${role} ${e.method} ${e.path}`).toContain(res.status);
        } else {
          expect(res.status, `${role} ${e.method} ${e.path}`).toBe(403);
        }
      }
    }
  });
});

describe('order fulfilment', () => {
  it('moves an order through picking, shipping and delivery with payment and stock effects', async () => {
    const shopper = await signedIn(ctx, ACCOUNTS.shopper);
    const { number, variantId } = await placePaidOrder(shopper, 2);
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    const before = stock(variantId);

    expect((await ops.post(`/api/admin/orders/${number}/transition`, { to: 'picking' })).body.order.status).toBe('picking');
    const shipped = await ops.post(`/api/admin/orders/${number}/transition`, { to: 'shipped', note: 'Packed by test' });
    expect(shipped.body.order).toMatchObject({ status: 'shipped', paymentStatus: 'captured' });
    const after = stock(variantId);
    expect(after.on_hand).toBe(before.on_hand - 2);
    expect(after.reserved).toBe(before.reserved - 2);
    expect(one(ctx.db, "SELECT 1 AS x FROM jobs WHERE type = 'shipment.track'")).toBeDefined();
    expect(one(ctx.db, "SELECT 1 AS x FROM audit_log WHERE action = 'order.status_changed'")).toBeDefined();

    const delivered = await ops.post(`/api/admin/orders/${number}/transition`, { to: 'delivered' });
    expect(delivered.body.order.deliveredAt).toBeTruthy();
    expect(delivered.body.order.allowedActions).toEqual([]);
  });

  it('rejects transitions the state machine does not allow', async () => {
    const shopper = await signedIn(ctx, ACCOUNTS.shopper);
    const { number } = await placePaidOrder(shopper);
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    expect((await ops.post(`/api/admin/orders/${number}/transition`, { to: 'delivered' })).status).toBe(409);
    expect((await ops.post(`/api/admin/orders/${number}/transition`, { to: 'paid' })).status).toBe(409);
  });

  it('lets customers cancel before picking, voiding payment and releasing stock', async () => {
    const shopper = await signedIn(ctx, ACCOUNTS.shopper);
    const { number, variantId } = await placePaidOrder(shopper, 1);
    const before = stock(variantId);
    const res = await shopper.post(`/api/account/orders/${number}/cancel`);
    expect(res.body.order).toMatchObject({ status: 'cancelled', paymentStatus: 'voided' });
    expect(stock(variantId).reserved).toBe(before.reserved - 1);
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    await ops.post(`/api/admin/orders/${number}/transition`, { to: 'picking' }).then((r) => expect(r.status).toBe(409));
  });

  it('support can view but not move orders', async () => {
    const shopper = await signedIn(ctx, ACCOUNTS.shopper);
    const { number } = await placePaidOrder(shopper);
    const support = await signedIn(ctx, ACCOUNTS.support);
    expect((await support.get(`/api/admin/orders/${number}`)).status).toBe(200);
    expect((await support.post(`/api/admin/orders/${number}/transition`, { to: 'picking' })).status).toBe(403);
  });
});

describe('returns', () => {
  async function deliveredOrder() {
    const shopper = await signedIn(ctx, ACCOUNTS.shopper);
    const { number, variantId } = await placePaidOrder(shopper, 2);
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    for (const to of ['picking', 'shipped', 'delivered']) await ops.post(`/api/admin/orders/${number}/transition`, { to });
    const order = (await shopper.get(`/api/account/orders/${number}`)).body.order;
    return { shopper, ops, order, variantId };
  }

  it('runs request → approve → receive → refund end to end', async () => {
    const { shopper, ops, order, variantId } = await deliveredOrder();
    const line = order.lines[0];
    expect(line.returnableQuantity).toBe(2);

    const created = await shopper.post('/api/account/returns', { orderNumber: order.number, reason: 'damaged', lines: [{ orderLineId: line.id, quantity: 1 }] });
    expect(created.status).toBe(201);
    const rma = created.body.return;
    expect(rma.status).toBe('requested');
    expect(rma.estimatedRefundMinor).toBeGreaterThan(0);

    const support = await signedIn(ctx, ACCOUNTS.support);
    expect((await support.post(`/api/admin/returns/${rma.number}/decision`, { decision: 'approve' })).body.return.status).toBe('approved');
    // Support may decide but not receive goods.
    expect((await support.post(`/api/admin/returns/${rma.number}/receive`, { lines: [{ returnLineId: rma.lines[0].id, restock: true }] })).status).toBe(403);

    const onHandBefore = stock(variantId).on_hand;
    const received = await ops.post(`/api/admin/returns/${rma.number}/receive`, { lines: [{ returnLineId: rma.lines[0].id, restock: true }] });
    expect(received.status).toBe(200);
    expect(received.body.return.status).toBe('refunded');
    expect(received.body.return.refundMinor).toBe(rma.estimatedRefundMinor);
    expect(stock(variantId).on_hand).toBe(onHandBefore + 1);

    const refreshed = (await shopper.get(`/api/account/orders/${order.number}`)).body.order;
    expect(refreshed.refundedMinor).toBe(rma.estimatedRefundMinor);
    expect(refreshed.paymentStatus).toBe('partially_refunded');
    expect(refreshed.lines[0].returnableQuantity).toBe(1);
  });

  it('enforces eligibility: quantity, ownership and the return window', async () => {
    const { shopper, order } = await deliveredOrder();
    const line = order.lines[0];
    expect((await shopper.post('/api/account/returns', { orderNumber: order.number, reason: 'other', lines: [{ orderLineId: line.id, quantity: 3 }] })).status).toBe(422);

    const merch = await signedIn(ctx, ACCOUNTS.merch);
    expect((await merch.post('/api/account/returns', { orderNumber: order.number, reason: 'other', lines: [{ orderLineId: line.id, quantity: 1 }] })).status).toBe(404);

    ctx.clock.advance(31 * 24 * 60 * 60 * 1000);
    await shopper.login(ACCOUNTS.shopper); // the old session has expired too
    const late = await shopper.post('/api/account/returns', { orderNumber: order.number, reason: 'other', lines: [{ orderLineId: line.id, quantity: 1 }] });
    expect(late.status).toBe(422);
  });

  it('requires a note to reject and lets customers cancel open requests', async () => {
    const { shopper, order } = await deliveredOrder();
    const created = await shopper.post('/api/account/returns', { orderNumber: order.number, reason: 'size_or_fit', lines: [{ orderLineId: order.lines[0].id, quantity: 1 }] });
    const support = await signedIn(ctx, ACCOUNTS.support);
    expect((await support.post(`/api/admin/returns/${created.body.return.number}/decision`, { decision: 'reject' })).status).toBe(400);
    const cancelled = await shopper.post(`/api/account/returns/${created.body.return.number}/cancel`);
    expect(cancelled.body.return.status).toBe('cancelled');
  });
});

describe('catalogue administration', () => {
  it('creates products with variants and prevents duplicate SKUs', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    const category = one<{ id: string }>(ctx.db, "SELECT id FROM categories WHERE slug = 'kitchen'");
    const body = {
      name: 'Enamel Camp Mug',
      categoryId: category?.id,
      brand: 'Fernway',
      variants: [{ sku: 'KIT-9001-BLUE', title: 'Blue', priceMinor: 1800 }],
    };
    const created = await merch.post('/api/admin/products', body);
    expect(created.status).toBe(201);
    expect(created.body.product).toMatchObject({ slug: 'enamel-camp-mug', status: 'draft' });
    const dupe = await merch.post('/api/admin/products', { ...body, name: 'Another Mug' });
    expect(dupe.status).toBe(409);
  });

  it('partial updates leave unspecified fields unchanged', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    const product = one<{ id: string; status: string; is_final_sale: number }>(ctx.db, "SELECT id, status, is_final_sale FROM products WHERE status = 'active' LIMIT 1");
    const res = await merch.patch(`/api/admin/products/${product?.id}`, { brand: 'Tidemark' });
    expect(res.status).toBe(200);
    expect(res.body.product.status).toBe('active');
    expect(res.body.product.isFinalSale).toBe(product?.is_final_sale === 1);
  });

  it('validates pricing on variant updates', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    const variant = one<{ id: string; price_minor: number }>(ctx.db, 'SELECT id, price_minor FROM variants LIMIT 1');
    const bad = await merch.patch(`/api/admin/variants/${variant?.id}`, { compareAtMinor: (variant?.price_minor ?? 0) - 1 });
    expect(bad.status).toBe(400);
    const ok = await merch.patch(`/api/admin/variants/${variant?.id}`, { priceMinor: 1234 });
    expect(ok.status).toBe(200);
  });

  it('creates and validates promotions', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    const ok = await merch.post('/api/admin/promotions', { code: 'summer15', name: 'Summer', kind: 'percent_off', value: 1500, startsAt: '2026-06-01T00:00:00Z' });
    expect(ok.status).toBe(201);
    expect(ok.body.promotion.code).toBe('SUMMER15');
    const tooBig = await merch.post('/api/admin/promotions', { name: 'Free', kind: 'percent_off', value: 9500, startsAt: '2026-06-01T00:00:00Z' });
    expect(tooBig.status).toBe(400);
    const backwards = await merch.post('/api/admin/promotions', { name: 'Odd', kind: 'amount_off', value: 100, startsAt: '2026-06-02T00:00:00Z', endsAt: '2026-06-01T00:00:00Z' });
    expect(backwards.status).toBe(400);
  });
});

describe('inventory administration', () => {
  it('records adjustments with history and refuses to go below reserved stock', async () => {
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    const level = one<{ variant_id: string; warehouse_id: string; on_hand: number; reserved: number }>(
      ctx.db,
      'SELECT variant_id, warehouse_id, on_hand, reserved FROM stock_levels WHERE reserved > 0 LIMIT 1',
    );
    if (!level) return;
    const res = await ops.post('/api/admin/inventory/adjustments', { variantId: level.variant_id, warehouseId: level.warehouse_id, delta: 5, reason: 'receiving' });
    expect(res.status).toBe(201);
    expect(res.body.row.onHand).toBe(level.on_hand + 5);
    const tooFar = await ops.post('/api/admin/inventory/adjustments', {
      variantId: level.variant_id,
      warehouseId: level.warehouse_id,
      delta: -(level.on_hand + 5 - level.reserved + 1),
      reason: 'shrinkage',
    });
    expect(tooFar.status).toBe(409);
    const systemOnly = await ops.post('/api/admin/inventory/adjustments', { variantId: level.variant_id, warehouseId: level.warehouse_id, delta: -1, reason: 'shipment' });
    expect(systemOnly.status).toBe(400);
    const history = await ops.get(`/api/admin/inventory/${level.variant_id}/history`);
    expect(history.body.items[0]).toMatchObject({ delta: 5, reason: 'receiving', actorName: 'Demo Operations Admin' });
  });

  it('filters low-stock rows', async () => {
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    const res = await ops.get('/api/admin/inventory?lowOnly=true&pageSize=100');
    expect(res.body.items.every((r: { low: boolean }) => r.low)).toBe(true);
  });
});

describe('reports', () => {
  it('summarises sales and exports CSV', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    const json = await merch.get('/api/admin/reports/sales?from=2026-01-01&to=2026-06-30&granularity=month');
    expect(json.status).toBe(200);
    expect(json.body.totals.orders).toBe(json.body.rows.reduce((n: number, r: { orders: number }) => n + r.orders, 0));
    const csv = await merch.get('/api/admin/reports/sales?from=2026-01-01&to=2026-06-30&granularity=month&format=csv');
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.headers['content-disposition']).toMatch(/attachment/);
    expect(csv.text.split('\r\n')[0]).toBe('period,orders,gross,discounts,refunds,net,average_order');
  });

  it('validates report ranges', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    expect((await merch.get('/api/admin/reports/sales?from=2024-01-01&to=2026-06-30')).status).toBe(400);
    expect((await merch.get('/api/admin/reports/top-products?from=2026-01-01&to=2026-06-30&limit=500')).status).toBe(400);
  });

  it('values inventory consistently with stock levels', async () => {
    const merch = await signedIn(ctx, ACCOUNTS.merch);
    const res = await merch.get('/api/admin/reports/inventory-valuation');
    const expected = one<{ v: number }>(ctx.db, 'SELECT SUM(sl.on_hand * v.price_minor) AS v FROM stock_levels sl JOIN variants v ON v.id = sl.variant_id');
    expect(res.body.totalMinor).toBe(expected?.v);
  });
});

describe('user administration', () => {
  it('prevents self-modification and removing the last admin, and revokes sessions on disable', async () => {
    const ops = await signedIn(ctx, ACCOUNTS.ops);
    const opsId = one<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE email = ?', ACCOUNTS.ops)?.id;
    expect((await ops.patch(`/api/admin/users/${opsId}`, { role: 'customer' })).status).toBe(403);

    const support = await signedIn(ctx, ACCOUNTS.support);
    const supportId = one<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE email = ?', ACCOUNTS.support)?.id;
    const disabled = await ops.patch(`/api/admin/users/${supportId}`, { status: 'disabled' });
    expect(disabled.body.user.status).toBe('disabled');
    expect((await support.get('/api/auth/me')).body.user).toBeNull();

    const promoted = await ops.patch(`/api/admin/users/${supportId}`, { role: 'ops_admin', status: 'active' });
    expect(promoted.status).toBe(200);
    // With two admins, the original can now be demoted by the second.
    const second = await signedIn(ctx, ACCOUNTS.support);
    expect((await second.patch(`/api/admin/users/${opsId}`, { role: 'support' })).status).toBe(200);
    const audit = all(ctx.db, "SELECT action FROM audit_log WHERE action = 'user.updated'");
    expect(audit.length).toBe(3);
  });

  it('shows support a customer profile with orders and addresses', async () => {
    const support = await signedIn(ctx, ACCOUNTS.support);
    const list = await support.get('/api/admin/customers?q=example.test&pageSize=5');
    expect(list.body.items.length).toBeGreaterThan(0);
    const detail = await support.get(`/api/admin/customers/${list.body.items[0].id}`);
    expect(detail.body.customer.role).toBe('customer');
    expect(Array.isArray(detail.body.addresses)).toBe(true);
    const staffId = one<{ id: string }>(ctx.db, 'SELECT id FROM users WHERE email = ?', ACCOUNTS.ops)?.id;
    expect((await support.get(`/api/admin/customers/${staffId}`)).status).toBe(404);
  });
});
