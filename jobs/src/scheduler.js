import { enqueue } from './queue.js';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Enqueues recurring maintenance jobs. Dedupe keys are derived from the
 * period so calling this repeatedly (every minute, or from several
 * processes) never creates duplicates.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Date} now
 */
export function scheduleRecurring(db, now) {
  const hourKey = now.toISOString().slice(0, 13);
  enqueue(db, 'stock.low_scan', {}, { runAt: now, dedupeKey: `low_scan:${hourKey}` });
  enqueue(db, 'sessions.purge', {}, { runAt: now, dedupeKey: `sessions_purge:${hourKey}` });

  const yesterday = new Date(now.getTime() - 24 * HOUR_MS).toISOString().slice(0, 10);
  enqueue(db, 'report.daily_sales', { date: yesterday }, { runAt: now, dedupeKey: `daily_sales:${yesterday}` });
}
