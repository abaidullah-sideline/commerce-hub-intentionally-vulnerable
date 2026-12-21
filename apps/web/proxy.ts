import { NextResponse, type NextRequest } from 'next/server';
import { sessionCookieNames, secureCookiesEnabled } from '@commerce-hub/contracts';

const { session } = sessionCookieNames(secureCookiesEnabled(process.env));

/**
 * Optimistic gate for signed-in areas: visitors without a session cookie are
 * sent to the login page before any rendering happens. This is only a UX
 * shortcut — every page and server action re-checks the user server-side,
 * and the API enforces authorisation independently.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(session)) return NextResponse.next();
  const login = new URL('/login', request.url);
  login.searchParams.set('returnTo', `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/account/:path*', '/admin/:path*', '/checkout/:path*'],
};
