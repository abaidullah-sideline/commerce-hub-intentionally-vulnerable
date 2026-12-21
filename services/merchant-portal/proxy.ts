import { NextResponse, type NextRequest } from 'next/server';

/** Sends signed-out visitors to the sign-in page before rendering seller pages. */
export function proxy(request: NextRequest) {
  if (request.cookies.has('mp_session')) return NextResponse.next();
  const signIn = new URL('/auth/signin', request.url);
  signIn.searchParams.set('next', request.nextUrl.pathname);
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: ['/listings/:path*', '/settings/:path*', '/payouts/:path*', '/reports/:path*'],
};
