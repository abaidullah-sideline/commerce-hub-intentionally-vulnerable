import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = /** @type {(password: string, salt: Buffer, keylen: number, options: import('node:crypto').ScryptOptions) => Promise<Buffer>} */ (
  promisify(scryptCallback)
);

/**
 * Stored credential format: `scrypt$<logN>$<r>$<p>$<salt b64url>$<hash b64url>`.
 * Parameters are embedded so the work factor can be raised later without
 * invalidating existing hashes (see `needsRehash`).
 */
export const DEFAULT_SCRYPT_PARAMS = Object.freeze({ logN: 15, r: 8, p: 1 });
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

/**
 * @param {{ logN: number, r: number, p: number }} params
 */
function scryptOptions(params) {
  const N = 2 ** params.logN;
  return { N, r: params.r, p: params.p, maxmem: 256 * N * params.r };
}

/**
 * @param {string} password
 * @param {{ logN: number, r: number, p: number }} [params]
 * @returns {Promise<string>}
 */
export async function hashPassword(password, params = DEFAULT_SCRYPT_PARAMS) {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, scryptOptions(params));
  return ['scrypt', params.logN, params.r, params.p, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

/**
 * @param {string} stored
 */
function parseStored(stored) {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, logN, r, p, salt, hash] = parts;
  const params = { logN: Number(logN), r: Number(r), p: Number(p) };
  if (![params.logN, params.r, params.p].every((n) => Number.isInteger(n) && n > 0) || params.logN > 20) return null;
  return { params, salt: Buffer.from(/** @type {string} */ (salt), 'base64url'), hash: Buffer.from(/** @type {string} */ (hash), 'base64url') };
}

/**
 * Constant-time verification. Returns false (never throws) for malformed
 * stored values so callers can treat every failure identically.
 *
 * @param {string} password
 * @param {string | null} stored
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(password, stored) {
  if (!stored) return false;
  const parsed = parseStored(stored);
  if (!parsed || parsed.hash.length !== KEY_LENGTH) return false;
  const candidate = await scrypt(password.normalize('NFKC'), parsed.salt, KEY_LENGTH, scryptOptions(parsed.params));
  return timingSafeEqual(candidate, parsed.hash);
}

/**
 * @param {string} stored
 * @param {{ logN: number, r: number, p: number }} [params]
 */
export function needsRehash(stored, params = DEFAULT_SCRYPT_PARAMS) {
  const parsed = parseStored(stored);
  return !parsed || parsed.params.logN < params.logN || parsed.params.r !== params.r || parsed.params.p !== params.p;
}

/**
 * A hash of a random value, used to equalise timing when a login names an
 * unknown account.
 */
let dummyHash = /** @type {Promise<string> | null} */ (null);
export function dummyPasswordHash() {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  return dummyHash;
}
