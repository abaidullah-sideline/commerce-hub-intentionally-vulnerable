import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Default database location used by local development: `<repo>/.data/commerce-hub.sqlite`. */
export const DEFAULT_DATABASE_PATH = resolve(PACKAGE_ROOT, '..', '.data', 'commerce-hub.sqlite');

/**
 * @typedef {import('node:sqlite').DatabaseSync} Database
 */

/**
 * Opens a SQLite database with the pragmas the application relies on.
 * `:memory:` is accepted for tests.
 *
 * @param {string} [path]
 * @returns {Database}
 */
export function openDatabase(path = DEFAULT_DATABASE_PATH) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  return db;
}

/**
 * Runs `fn` inside a write transaction. `BEGIN IMMEDIATE` takes the write
 * lock up front so concurrent writers (API and worker processes) serialise
 * cleanly instead of failing on lock upgrade. Nested calls reuse the outer
 * transaction via a savepoint.
 *
 * @template T
 * @param {Database} db
 * @param {() => T} fn
 * @returns {T}
 */
export function withTransaction(db, fn) {
  if (db.isTransaction) {
    const name = `sp_${Math.random().toString(36).slice(2, 10)}`;
    db.exec(`SAVEPOINT ${name}`);
    try {
      const result = fn();
      db.exec(`RELEASE ${name}`);
      return result;
    } catch (error) {
      db.exec(`ROLLBACK TO ${name}`);
      db.exec(`RELEASE ${name}`);
      throw error;
    }
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Atomically increments a single-row sequence table and returns the new value.
 *
 * @param {Database} db
 * @param {'order_sequence' | 'return_sequence'} table
 * @returns {number}
 */
export function nextSequenceValue(db, table) {
  const allowed = new Set(['order_sequence', 'return_sequence']);
  if (!allowed.has(table)) throw new Error(`unknown sequence ${table}`);
  const row = /** @type {{ value: number } | undefined} */ (
    db.prepare(`UPDATE ${table} SET value = value + 1 WHERE id = 1 RETURNING value`).get()
  );
  if (!row) throw new Error(`sequence ${table} is not initialised`);
  return row.value;
}
