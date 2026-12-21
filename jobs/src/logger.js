/**
 * Minimal structured logger for the worker process (one JSON object per line).
 * Payloads are expected to contain identifiers only, never personal data.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/**
 * @typedef {{ debug: Function, info: Function, warn: Function, error: Function }} WorkerLogger
 */

/**
 * @param {keyof typeof LEVELS} [level]
 * @returns {WorkerLogger}
 */
export function createLogger(level = 'info') {
  const threshold = LEVELS[level] ?? LEVELS.info;
  /** @param {keyof typeof LEVELS} lvl */
  const emit = (lvl) => (/** @type {Record<string, unknown>} */ fields, /** @type {string} */ msg) => {
    if (LEVELS[lvl] < threshold) return;
    const line = JSON.stringify({ level: lvl, time: new Date().toISOString(), service: 'commerce-hub-jobs', msg, ...fields });
    (lvl === 'error' || lvl === 'warn' ? process.stderr : process.stdout).write(`${line}\n`);
  };
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}
