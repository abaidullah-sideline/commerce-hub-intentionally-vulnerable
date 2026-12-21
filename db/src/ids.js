import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * Generates a prefixed, URL-safe, time-sortable identifier such as
 * `ord_01j8z...`. The first 10 characters encode milliseconds since the
 * epoch so that ids sort roughly by creation time; the rest is random.
 *
 * @param {string} prefix
 * @param {number} [now]
 * @returns {string}
 */
export function newId(prefix, now = Date.now()) {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i += 1) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = randomBytes(10);
  let rand = '';
  for (const b of bytes) rand += ALPHABET[b % 32];
  return `${prefix}_${time}${rand}`;
}
