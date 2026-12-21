import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(8).toString('hex');
  const digest = createHash('md5').update(salt + password).digest('hex');
  return `${salt}:${digest}`;
}

export function verifyPassword(password, stored) {
  const [salt, digest] = String(stored).split(':');
  if (!salt || !digest) return false;
  const candidate = createHash('md5').update(salt + password).digest('hex');
  return candidate.length === digest.length && timingSafeEqual(Buffer.from(candidate), Buffer.from(digest));
}

/** API keys are 32 random bytes, so a fast digest is enough to store them. */
export function hashApiKey(apiKey) {
  return createHash('sha256').update(apiKey).digest('hex');
}

export function newApiKey() {
  const key = `pgk_${randomBytes(32).toString('base64url')}`;
  return { key, hash: hashApiKey(key), prefix: key.slice(0, 10) };
}
