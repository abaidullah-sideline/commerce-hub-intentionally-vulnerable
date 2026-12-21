import 'server-only';
import { cookies, headers } from 'next/headers';
import { ApiClient, CSRF_HEADER, sessionCookieNames, secureCookiesEnabled } from '@commerce-hub/contracts';
import { lastForwardedHop, parseSetCookie } from '../set-cookie';

const API_BASE_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
export const COOKIE_NAMES = sessionCookieNames(secureCookiesEnabled(process.env));
const RELAYED = new Set([COOKIE_NAMES.session, COOKIE_NAMES.csrf]);

/**
 * Creates an API client for the current request. It forwards only the
 * session and CSRF cookies (never other browser cookies) and keeps a local
 * copy so a login followed by another call in the same action uses the new
 * session. With `relayCookies`, Set-Cookie headers from the API are copied
 * to the browser; that is only permitted inside Server Actions and Route
 * Handlers.
 */
export async function getApi(options: { relayCookies?: boolean } = {}): Promise<ApiClient> {
  const jar = await cookies();
  const incoming = await headers();
  const local = new Map<string, string>();
  for (const name of RELAYED) {
    const value = jar.get(name)?.value;
    if (value) local.set(name, value);
  }
  const clientIp = lastForwardedHop(incoming.get('x-forwarded-for'));
  const userAgent = (incoming.get('user-agent') ?? 'commerce-hub-web').slice(0, 200);

  return new ApiClient({
    baseUrl: API_BASE_URL,
    headers: () => {
      const h: Record<string, string> = { 'user-agent': userAgent };
      if (local.size > 0) h.cookie = [...local].map(([k, v]) => `${k}=${v}`).join('; ');
      const csrf = local.get(COOKIE_NAMES.csrf);
      if (csrf) h[CSRF_HEADER] = csrf;
      if (clientIp) h['x-forwarded-for'] = clientIp;
      return h;
    },
    onResponse: (response) => {
      for (const raw of response.headers.getSetCookie()) {
        const cookie = parseSetCookie(raw);
        if (!cookie || !RELAYED.has(cookie.name)) continue;
        const removed = cookie.maxAge === 0 || cookie.value === '';
        if (removed) local.delete(cookie.name);
        else local.set(cookie.name, cookie.value);
        if (!options.relayCookies) continue;
        if (removed) jar.delete(cookie.name);
        else {
          jar.set(cookie.name, cookie.value, {
            httpOnly: cookie.httpOnly,
            secure: cookie.secure,
            sameSite: cookie.sameSite,
            path: '/',
            ...(cookie.maxAge !== undefined ? { maxAge: cookie.maxAge } : {}),
          });
        }
      }
    },
  });
}
