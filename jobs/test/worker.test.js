import { beforeEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase, seedDatabase } from '@commerce-hub/db';
import { simulatedReviewDecision } from '@commerce-hub/domain';
import { claimNext, createLogger, enqueue, recoverStale, scheduleRecurring, Worker } from '../src/index.js';

const START = new Date('2026-06-30T12:00:00.000Z');

/** @type {import('node:sqlite').DatabaseSync} */
let db;
let clock = START.getTime();
const now = () => new Date(clock);
const advance = (/** @type {number} */ ms) => {
  clock += ms;
};

beforeEach(async () => {
  clock = START.getTime();
  db = openDatabase(':memory:');
  migrate(db);
  await seedDatabase(db, { seed: 99, now: START, customers: 15, orders: 120, demoPassword: 'synthetic test passphrase', hashParams: { logN: 10, r: 8, p: 1 } });
});

/** @param {Record<string, import('../src/worker.js').Handler>} [handlers] */
function worker(handlers) {
  return new Worker({ db, logger: createLogger('silent'), now, settings: { trackingStepMs: 60_000 }, ...(handlers ? { handlers } : {}) });
}

/** @param {string} sql @param {...(string|number|null)} params */
const get = (sql, ...params) => /** @type {any} */ (db.prepare(sql).get(...params));

describe('queue', () => {
  it('claims each due job exactly once, in run_at order', () => {
    enqueue(db, 'a', {}, { runAt: new Date(clock - 2000) });
    enqueue(db, 'b', {}, { runAt: new Date(clock - 1000) });
    enqueue(db, 'later', {}, { runAt: new Date(clock + 60_000) });
    expect(claimNext(db, now())?.type).toBe('a');
    expect(claimNext(db, now())?.type).toBe('b');
    expect(claimNext(db, now())).toBeUndefined();
  });

  it('ignores duplicate dedupe keys', () => {
    enqueue(db, 'x', {}, { runAt: now(), dedupeKey: 'same' });
    enqueue(db, 'x', {}, { runAt: now(), dedupeKey: 'same' });
    expect(get("SELECT COUNT(*) AS n FROM jobs WHERE dedupe_key = 'same'").n).toBe(1);
  });

  it('re-queues jobs stuck in running', () => {
    enqueue(db, 'x', {}, { runAt: now() });
    claimNext(db, now());
    advance(10 * 60 * 1000);
    expect(recoverStale(db, now(), 5 * 60 * 1000)).toBe(1);
    expect(claimNext(db, now())?.type).toBe('x');
  });
});

describe('worker retries', () => {
  it('backs off after failures and gives up after max attempts', () => {
    let calls = 0;
    const w = worker({
      flaky: () => {
        calls += 1;
        throw new Error('simulated failure');
      },
    });
    enqueue(db, 'flaky', {}, { runAt: now() });
    w.drain();
    let job = get("SELECT status, attempts, run_at, last_error FROM jobs WHERE type = 'flaky'");
    expect(job).toMatchObject({ status: 'queued', attempts: 1, last_error: 'simulated failure' });
    expect(new Date(job.run_at).getTime()).toBe(clock + 60_000);
    for (let i = 0; i < 10; i += 1) {
      advance(60 * 60 * 1000);
      w.drain();
    }
    job = get("SELECT status, attempts FROM jobs WHERE type = 'flaky'");
    expect(job).toMatchObject({ status: 'failed', attempts: 5 });
    expect(calls).toBe(5);
  });

  it('fails unknown job types instead of crashing', () => {
    enqueue(db, 'mystery', {}, { runAt: now() });
    expect(() => worker().drain()).not.toThrow();
    expect(get("SELECT last_error FROM jobs WHERE type = 'mystery'").last_error).toMatch(/no handler/);
  });
});

describe('handlers', () => {
  it('dispatches pending email notifications to the simulated mail log once', () => {
    const user = get("SELECT id, email FROM users WHERE email = 'shopper@commerce-hub.test'");
    db.prepare(
      `INSERT INTO notifications (id, user_id, audience, channel, template, subject, body, status, created_at)
       VALUES ('ntf_test000001', ?, 'user', 'email', 'welcome', 'Hello', 'Body', 'pending', ?)`,
    ).run(user.id, now().toISOString());
    enqueue(db, 'notification.dispatch', { notificationId: 'ntf_test000001' }, { runAt: now() });
    enqueue(db, 'notification.dispatch', { notificationId: 'ntf_test000001' }, { runAt: now() });
    worker().drain();
    expect(get('SELECT COUNT(*) AS n FROM email_log WHERE notification_id = ?', 'ntf_test000001').n).toBe(1);
    expect(get('SELECT to_address FROM email_log').to_address).toBe(user.email);
    expect(get("SELECT status FROM notifications WHERE id = 'ntf_test000001'").status).toBe('sent');
  });

  it('settles held payments according to the simulated provider decision', () => {
    // Put two paid orders back into review, with references the simulated provider approves and declines.
    const refFor = (/** @type {'succeeded' | 'declined'} */ want) => {
      for (let i = 0; ; i += 1) if (simulatedReviewDecision(`simpay_review_${i}`) === want) return `simpay_review_${i}`;
    };
    const paid = /** @type {{ id: string }[]} */ (db.prepare("SELECT id FROM orders WHERE status IN ('paid', 'picking') ORDER BY id LIMIT 2").all());
    expect(paid).toHaveLength(2);
    const refs = [refFor('succeeded'), refFor('declined')];
    paid.forEach((o, i) => {
      db.prepare("UPDATE orders SET status = 'pending_payment', payment_status = 'pending' WHERE id = ?").run(o.id);
      db.prepare("UPDATE payments SET status = 'pending', provider_ref = ? WHERE order_id = ? AND kind = 'authorization'").run(refs[i] ?? '', o.id);
    });
    const pending = paid.map((o, i) => ({ id: o.id, provider_ref: refs[i] ?? '' }));
    const reservedBefore = get('SELECT SUM(reserved) AS r FROM stock_levels').r;
    for (const o of pending) enqueue(db, 'payment.reconcile', { orderId: o.id }, { runAt: now() });
    worker().drain();
    let released = 0;
    for (const o of pending) {
      const expected = simulatedReviewDecision(o.provider_ref) === 'succeeded' ? 'paid' : 'cancelled';
      expect(get('SELECT status FROM orders WHERE id = ?', o.id).status).toBe(expected);
      if (expected === 'cancelled') released += get('SELECT SUM(quantity) AS q FROM order_lines WHERE order_id = ?', o.id).q;
    }
    expect(get('SELECT SUM(reserved) AS r FROM stock_levels').r).toBe(reservedBefore - released);
    // Running again is a no-op.
    for (const o of pending) enqueue(db, 'payment.reconcile', { orderId: o.id }, { runAt: now() });
    expect(() => worker().drain()).not.toThrow();
  });

  it('walks a shipped order through carrier scans to delivery', () => {
    const order = get("SELECT id, user_id FROM orders WHERE status = 'shipped' LIMIT 1");
    expect(order).toBeDefined();
    enqueue(db, 'shipment.track', { orderId: order.id }, { runAt: now() });
    const w = worker();
    for (let i = 0; i < 6; i += 1) {
      w.drain();
      advance(61_000);
    }
    expect(get('SELECT status, delivered_at FROM orders WHERE id = ?', order.id).status).toBe('delivered');
    expect(get("SELECT COUNT(*) AS n FROM order_events WHERE order_id = ? AND type = 'tracking'", order.id).n).toBe(5);
    expect(get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND template = 'order_delivered'", order.user_id).n).toBe(1);
  });

  it('raises low-stock alerts at most once a day per SKU and warehouse', () => {
    db.prepare('UPDATE stock_levels SET on_hand = reserved WHERE rowid IN (SELECT rowid FROM stock_levels LIMIT 3)').run();
    enqueue(db, 'stock.low_scan', {}, { runAt: now() });
    worker().drain();
    const first = get("SELECT COUNT(*) AS n FROM notifications WHERE template = 'low_stock_alert'").n;
    expect(first).toBeGreaterThanOrEqual(3);
    enqueue(db, 'stock.low_scan', {}, { runAt: now() });
    worker().drain();
    expect(get("SELECT COUNT(*) AS n FROM notifications WHERE template = 'low_stock_alert'").n).toBe(first);
  });

  it('stores idempotent daily sales snapshots', () => {
    const date = '2026-06-20';
    enqueue(db, 'report.daily_sales', { date }, { runAt: now() });
    enqueue(db, 'report.daily_sales', { date }, { runAt: now() });
    worker().drain();
    expect(get("SELECT COUNT(*) AS n FROM report_snapshots WHERE kind = 'daily_sales'").n).toBe(1);
    const expected = get(
      "SELECT COUNT(*) AS n FROM orders WHERE status IN ('paid','picking','shipped','delivered') AND placed_at >= '2026-06-20T00:00:00.000Z' AND placed_at < '2026-06-21T00:00:00.000Z'",
    ).n;
    expect(JSON.parse(get('SELECT data_json FROM report_snapshots').data_json).orders).toBe(expected);
  });

  it('rejects malformed report dates', () => {
    enqueue(db, 'report.daily_sales', { date: '20/06/2026' }, { runAt: now() });
    worker().drain();
    expect(get("SELECT last_error FROM jobs WHERE type = 'report.daily_sales'").last_error).toMatch(/YYYY-MM-DD/);
  });

  it('purges expired sessions', () => {
    db.prepare("INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, last_seen_at, expires_at) VALUES ('h1', NULL, 't', 'x', 'x', '2000-01-01T00:00:00.000Z')").run();
    enqueue(db, 'sessions.purge', {}, { runAt: now() });
    worker().drain();
    expect(get("SELECT COUNT(*) AS n FROM sessions WHERE id_hash = 'h1'").n).toBe(0);
  });
});

describe('scheduler', () => {
  it('enqueues recurring jobs once per period', () => {
    scheduleRecurring(db, now());
    scheduleRecurring(db, now());
    expect(get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'stock.low_scan'").n).toBe(1);
    expect(get("SELECT payload_json FROM jobs WHERE type = 'report.daily_sales'").payload_json).toBe('{"date":"2026-06-29"}');
    advance(60 * 60 * 1000);
    scheduleRecurring(db, now());
    expect(get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'stock.low_scan'").n).toBe(2);
  });
});
