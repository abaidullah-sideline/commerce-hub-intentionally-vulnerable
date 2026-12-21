import { retryDelayMs } from '@commerce-hub/domain';
import { claimNext, recoverStale } from './queue.js';
import { snapshotDailySales } from './handlers/daily-sales-report.js';
import { scanLowStock } from './handlers/low-stock-scan.js';
import { dispatchNotification } from './handlers/notification-dispatch.js';
import { reconcilePayment } from './handlers/payment-reconcile.js';
import { purgeSessions } from './handlers/sessions-purge.js';
import { trackShipment } from './handlers/shipment-tracking.js';

/**
 * @typedef {object} WorkerSettings
 * @property {number} pollIntervalMs
 * @property {number} trackingStepMs   Simulated time between carrier scans.
 * @property {number} staleAfterMs     Running jobs older than this are re-queued.
 */

/**
 * @typedef {object} HandlerContext
 * @property {import('node:sqlite').DatabaseSync} db
 * @property {() => Date} now
 * @property {WorkerSettings} settings
 */

/** @typedef {(ctx: HandlerContext, payload: Record<string, unknown>) => Record<string, unknown>} Handler */

/** @type {Readonly<Record<string, Handler>>} */
export const HANDLERS = Object.freeze({
  'notification.dispatch': dispatchNotification,
  'payment.reconcile': reconcilePayment,
  'shipment.track': trackShipment,
  'stock.low_scan': scanLowStock,
  'report.daily_sales': snapshotDailySales,
  'sessions.purge': purgeSessions,
});

export const DEFAULT_SETTINGS = Object.freeze({ pollIntervalMs: 1_000, trackingStepMs: 30 * 60 * 1000, staleAfterMs: 5 * 60 * 1000 });

/**
 * Polls the jobs table and runs due jobs one at a time. Failures are retried
 * with exponential backoff until `max_attempts`, after which the job is
 * marked failed with its last error for an operator to inspect.
 */
export class Worker {
  /**
   * @param {{ db: import('node:sqlite').DatabaseSync, logger: import('./logger.js').WorkerLogger, now?: () => Date, settings?: Partial<WorkerSettings>, handlers?: Record<string, Handler> }} options
   */
  constructor({ db, logger, now = () => new Date(), settings = {}, handlers = HANDLERS }) {
    this.db = db;
    this.logger = logger;
    this.now = now;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.handlers = handlers;
    /** @type {NodeJS.Timeout | null} */
    this.timer = null;
    this.running = false;
  }

  /**
   * Runs at most one due job. Returns the job type processed, or null if idle.
   * @returns {string | null}
   */
  runOnce() {
    const job = claimNext(this.db, this.now());
    if (!job) return null;
    const handler = this.handlers[job.type];
    /** @type {HandlerContext} */
    const ctx = { db: this.db, now: this.now, settings: this.settings };
    try {
      if (!handler) throw new Error(`no handler registered for ${job.type}`);
      const payload = /** @type {Record<string, unknown>} */ (JSON.parse(job.payload_json));
      const result = handler(ctx, payload);
      this.db.prepare("UPDATE jobs SET status = 'succeeded', locked_at = NULL, last_error = NULL, updated_at = ? WHERE id = ?").run(this.now().toISOString(), job.id);
      this.logger.info({ jobId: job.id, type: job.type, attempt: job.attempts, ...result }, 'job succeeded');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const exhausted = job.attempts >= job.max_attempts;
      const retryAt = new Date(this.now().getTime() + retryDelayMs(job.attempts)).toISOString();
      this.db
        .prepare('UPDATE jobs SET status = ?, locked_at = NULL, last_error = ?, run_at = ?, updated_at = ? WHERE id = ?')
        .run(exhausted ? 'failed' : 'queued', message.slice(0, 500), exhausted ? job.run_at : retryAt, this.now().toISOString(), job.id);
      this.logger[exhausted ? 'error' : 'warn']({ jobId: job.id, type: job.type, attempt: job.attempts, error: message }, exhausted ? 'job failed permanently' : 'job failed; will retry');
    }
    return job.type;
  }

  /** Processes every job that is currently due (used by tests and the CLI `drain` mode). */
  drain(limit = 1_000) {
    let processed = 0;
    while (processed < limit && this.runOnce() !== null) processed += 1;
    return processed;
  }

  start() {
    if (this.running) return;
    this.running = true;
    recoverStale(this.db, this.now(), this.settings.staleAfterMs);
    const tick = () => {
      if (!this.running) return;
      try {
        const processed = this.drain(50);
        if (processed === 0) recoverStale(this.db, this.now(), this.settings.staleAfterMs);
      } catch (error) {
        this.logger.error({ error: error instanceof Error ? error.message : String(error) }, 'worker loop error');
      }
      this.timer = setTimeout(tick, this.settings.pollIntervalMs);
    };
    tick();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
