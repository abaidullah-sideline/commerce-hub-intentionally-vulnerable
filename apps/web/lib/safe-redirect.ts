const PLACEHOLDER_ORIGIN = 'http://commerce-hub.invalid';

/**
 * Returns `value` if it is a same-site relative path, otherwise `fallback`.
 * Rejects absolute URLs, protocol-relative (`//host`) and backslash tricks
 * (`/\host`), and control characters, so login redirects cannot send users
 * to another site.
 */
export function safeReturnTo(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2_000) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (/[\p{Cc}\\]/u.test(value)) return fallback;
  let url: URL;
  try {
    url = new URL(value, PLACEHOLDER_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
