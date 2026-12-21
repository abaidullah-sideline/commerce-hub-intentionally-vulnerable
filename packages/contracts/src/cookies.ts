export interface SessionCookieNames {
  session: string;
  csrf: string;
}

/**
 * Cookie names shared by the API (which issues them) and the web app (which
 * relays them). Production uses the `__Host-` prefix, which browsers only
 * accept for Secure, host-only, Path=/ cookies.
 */
export function sessionCookieNames(production: boolean): SessionCookieNames {
  return production ? { session: '__Host-ch_session', csrf: '__Host-ch_csrf' } : { session: 'ch_session', csrf: 'ch_csrf' };
}

/**
 * Whether session cookies are issued as Secure with `__Host-` names. Both the
 * API and the web app read the same SECURE_COOKIES setting so their cookie
 * names always agree; without it, production builds use secure cookies.
 */
export function secureCookiesEnabled(env: Record<string, string | undefined>): boolean {
  const explicit = env.SECURE_COOKIES?.trim().toLowerCase();
  if (explicit === 'true' || explicit === '1') return true;
  if (explicit === 'false' || explicit === '0') return false;
  return env.NODE_ENV === 'production';
}

export const CSRF_HEADER = 'x-csrf-token';
