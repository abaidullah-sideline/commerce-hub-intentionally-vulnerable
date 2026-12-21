import type { DatabaseSync } from 'node:sqlite';
import { newId } from '@commerce-hub/db';
import type { Clock } from '../platform/clock.ts';
import { run } from '../platform/sql.ts';

export const JOB_TYPES = [
  'notification.dispatch',
  'payment.reconcile',
  'shipment.track',
  'stock.low_scan',
  'report.daily_sales',
  'sessions.purge',
] as const;
export type JobType = (typeof JOB_TYPES)[number];

/**
 * Enqueues background work in the `jobs` table (transactional outbox).
 * Because jobs share the application database, a job enqueued inside a
 * transaction only becomes visible to the worker if that transaction commits.
 */
export class JobQueue {
  private readonly db: DatabaseSync;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, clock: Clock) {
    this.db = db;
    this.clock = clock;
  }

  enqueue(type: JobType, payload: Record<string, unknown>, options: { delayMs?: number; dedupeKey?: string } = {}): void {
    const now = this.clock.now();
    const runAt = new Date(now.getTime() + (options.delayMs ?? 0));
    run(
      this.db,
      `INSERT INTO jobs (id, type, payload_json, status, attempts, max_attempts, run_at, dedupe_key, created_at, updated_at)
       VALUES (?, ?, ?, 'queued', 0, 5, ?, ?, ?, ?)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      newId('job'),
      type,
      JSON.stringify(payload),
      runAt.toISOString(),
      options.dedupeKey ?? null,
      now.toISOString(),
      now.toISOString(),
    );
  }
}
