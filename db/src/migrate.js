import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/**
 * @typedef {{ version: string, file: string }} Migration
 */

/** @returns {Migration[]} */
export function listMigrations(dir = MIGRATIONS_DIR) {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((file) => ({ version: file.slice(0, 3), file: join(dir, file) }));
}

/**
 * Applies pending migrations in order, each inside its own transaction.
 * Returns the versions that were applied.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} [dir]
 * @returns {string[]}
 */
export function migrate(db, dir = MIGRATIONS_DIR) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  ) STRICT`);
  const applied = new Set(
    /** @type {{ version: string }[]} */ (db.prepare('SELECT version FROM schema_migrations').all()).map((r) => r.version),
  );
  const done = [];
  for (const migration of listMigrations(dir)) {
    if (applied.has(migration.version)) continue;
    const sql = readFileSync(migration.file, 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(`migration ${migration.version} failed: ${/** @type {Error} */ (error).message}`, { cause: error });
    }
    done.push(migration.version);
  }
  return done;
}
