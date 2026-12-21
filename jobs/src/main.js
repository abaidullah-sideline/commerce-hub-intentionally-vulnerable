import { DEFAULT_DATABASE_PATH, migrate, openDatabase } from '@commerce-hub/db';
import { createLogger } from './logger.js';
import { scheduleRecurring } from './scheduler.js';
import { Worker } from './worker.js';

/**
 * Worker process entry point. `--drain` processes everything currently due
 * and exits (handy for demos and scripted checks); otherwise it polls until
 * interrupted.
 */
const level = /** @type {'debug' | 'info' | 'warn' | 'error' | 'silent'} */ (process.env.LOG_LEVEL ?? 'info');
const logger = createLogger(level);
const db = openDatabase(process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH);
migrate(db);

const trackingStepMs = Number(process.env.TRACKING_STEP_MS ?? 30 * 60 * 1000);
const worker = new Worker({ db, logger, settings: { trackingStepMs: Number.isFinite(trackingStepMs) && trackingStepMs > 0 ? trackingStepMs : 30 * 60 * 1000 } });

scheduleRecurring(db, new Date());

if (process.argv.includes('--drain')) {
  const processed = worker.drain();
  logger.info({ processed }, 'drained due jobs');
  db.close();
} else {
  const scheduler = setInterval(() => scheduleRecurring(db, new Date()), 60_000);
  worker.start();
  logger.info({ trackingStepMs }, 'worker started');
  const shutdown = () => {
    clearInterval(scheduler);
    worker.stop();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
