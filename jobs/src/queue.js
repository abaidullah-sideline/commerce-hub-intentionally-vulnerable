import { newId } from '@commerce-hub/db';

/**
 * @typedef {object} JobRow
 * @property {string} id
 * @property {string} type
 * @property {string} payload_json
 * @property {number} attempts
 * @property {number} max_attempts
 * @property {string} run_at
 */

/**
 * Enqueues a job; duplicate `dedupeKey`s are ignored so schedulers can be
 * re-run safely.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} type
 * @param {Record<string, unknown>} payload
 * @param {{ runAt: Date, dedupeKey?: string | null }} options
 */
export function enqueue(db, type, payload, { runAt, dedupeKey = null }) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO jobs (id, type, payload_json, status, attempts, max_attempts, run_at, dedupe_key, created_at, updated_at)
     VALUES (?, ?, ?, 'queued', 0, 5, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING`,
  ).run(newId('job'), type, JSON.stringify(payload), runAt.toISOString(), dedupeKey, now, now);
}

/**
 * Atomically claims the next due job. A single UPDATE ... RETURNING means two
 * worker processes can never claim the same job.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Date} now
 * @returns {JobRow | undefined}
 */
export function claimNext(db, now) {
  const at = now.toISOString();
  return /** @type {JobRow | undefined} */ (
    db
      .prepare(
        `UPDATE jobs SET status = 'running', locked_at = ?, attempts = attempts + 1, updated_at = ?
          WHERE id = (SELECT id FROM jobs WHERE status = 'queued' AND run_at <= ? ORDER BY run_at, id LIMIT 1)
        RETURNING id, type, payload_json, attempts, max_attempts, run_at`,
      )
      .get(at, at, at)
  );
}

/**
 * Returns jobs stuck in `running` (e.g. after a crash) to the queue.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Date} now
 * @param {number} staleAfterMs
 */
export function recoverStale(db, now, staleAfterMs) {
  const cutoff = new Date(now.getTime() - staleAfterMs).toISOString();
  return Number(
    db.prepare("UPDATE jobs SET status = 'queued', locked_at = NULL, updated_at = ? WHERE status = 'running' AND locked_at < ?").run(now.toISOString(), cutoff).changes,
  );
}
