import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  migrate,
  needsRehash,
  newId,
  nextSequenceValue,
  openDatabase,
  seedDatabase,
  verifyPassword,
  withTransaction,
} from '../src/index.js';

const FAST_HASH = { logN: 10, r: 8, p: 1 };

function freshDb() {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

describe('migrations', () => {
  it('apply once and are idempotent', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db)).toEqual(['001']);
    expect(migrate(db)).toEqual([]);
    db.close();
  });

  it('enforce reserved <= on_hand at the schema level', () => {
    const db = freshDb();
    db.exec(`INSERT INTO categories (id, slug, name) VALUES ('c', 'c', 'C');
      INSERT INTO products (id, slug, name, category_id, brand, status, created_at, updated_at) VALUES ('p', 'p', 'P', 'c', 'B', 'active', 'x', 'x');
      INSERT INTO variants (id, product_id, sku, title, price_minor) VALUES ('v', 'p', 'AB-1', 'Default', 100);
      INSERT INTO warehouses (id, code, name, region) VALUES ('w', 'W', 'W', 'ER');`);
    expect(() => db.exec("INSERT INTO stock_levels (variant_id, warehouse_id, on_hand, reserved) VALUES ('v', 'w', 1, 2)")).toThrow();
    db.close();
  });
});

describe('transactions', () => {
  it('roll back on error, including nested savepoints', () => {
    const db = freshDb();
    db.exec("INSERT INTO warehouses (id, code, name, region) VALUES ('w1', 'A', 'A', 'ER')");
    expect(() =>
      withTransaction(db, () => {
        db.exec("UPDATE warehouses SET name = 'changed'");
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(db.prepare('SELECT name FROM warehouses').get()).toEqual({ name: 'A' });

    withTransaction(db, () => {
      db.exec("UPDATE warehouses SET name = 'outer'");
      expect(() =>
        withTransaction(db, () => {
          db.exec("UPDATE warehouses SET name = 'inner'");
          throw new Error('inner failure');
        }),
      ).toThrow();
    });
    expect(db.prepare('SELECT name FROM warehouses').get()).toEqual({ name: 'outer' });
    db.close();
  });

  it('hands out increasing sequence values and rejects unknown sequences', () => {
    const db = freshDb();
    expect(nextSequenceValue(db, 'order_sequence')).toBe(1);
    expect(nextSequenceValue(db, 'order_sequence')).toBe(2);
    // @ts-expect-error deliberately invalid table name
    expect(() => nextSequenceValue(db, 'users')).toThrow(/unknown sequence/);
    db.close();
  });
});

describe('ids', () => {
  it('are prefixed, unique and time-sortable', () => {
    const a = newId('ord', 1_000);
    const b = newId('ord', 2_000);
    expect(a).toMatch(/^ord_[0-9a-z]{20}$/);
    expect(a < b).toBe(true);
    expect(new Set(Array.from({ length: 500 }, () => newId('x'))).size).toBe(500);
  });
});

describe('password hashing', () => {
  it('verifies correct passwords only', async () => {
    const stored = await hashPassword('correct horse battery', FAST_HASH);
    expect(stored.startsWith('scrypt$10$8$1$')).toBe(true);
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('correct horse batterY', stored)).toBe(false);
  });

  it('treats malformed or missing hashes as failures', async () => {
    expect(await verifyPassword('x', null)).toBe(false);
    expect(await verifyPassword('x', 'plain-text')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$99$8$1$aa$bb')).toBe(false);
  });

  it('flags weaker parameters for rehash', async () => {
    const stored = await hashPassword('correct horse battery', FAST_HASH);
    expect(needsRehash(stored)).toBe(true);
    expect(needsRehash(stored, FAST_HASH)).toBe(false);
  });
});

describe('seed', () => {
  const options = { seed: 7, now: new Date('2026-06-30T12:00:00Z'), customers: 20, orders: 60, demoPassword: 'demo password for tests', hashParams: FAST_HASH };

  it('is deterministic for a given seed and date', async () => {
    const a = freshDb();
    const b = freshDb();
    const sa = await seedDatabase(a, options);
    const sb = await seedDatabase(b, options);
    expect(sa.counts).toEqual(sb.counts);
    const totals = (/** @type {import('node:sqlite').DatabaseSync} */ db) => db.prepare('SELECT number, total_minor, status FROM orders ORDER BY number').all();
    expect(totals(a)).toEqual(totals(b));
  });

  it('produces internally consistent orders and stock', async () => {
    const db = freshDb();
    await seedDatabase(db, options);
    const mismatched = db
      .prepare(`SELECT o.number FROM orders o
        WHERE o.subtotal_minor - o.discount_minor != (SELECT SUM(line_total_minor) FROM order_lines WHERE order_id = o.id)
           OR o.total_minor != o.subtotal_minor - o.discount_minor + o.shipping_minor + o.tax_minor`)
      .all();
    expect(mismatched).toEqual([]);
    const openReserved = db.prepare(`SELECT COALESCE(SUM(ol.quantity), 0) AS q FROM order_lines ol JOIN orders o ON o.id = ol.order_id
      WHERE o.status IN ('pending_payment', 'paid', 'picking')`).get();
    const reserved = db.prepare('SELECT SUM(reserved) AS q FROM stock_levels').get();
    expect(reserved).toEqual(openReserved);
    const emails = /** @type {{ email: string }[]} */ (db.prepare('SELECT email FROM users').all());
    expect(emails.every((e) => e.email.endsWith('.test'))).toBe(true);
  });

  it('refuses to seed twice', async () => {
    const db = freshDb();
    await seedDatabase(db, options);
    await expect(seedDatabase(db, options)).rejects.toThrow(/already contains data/);
  });
});
