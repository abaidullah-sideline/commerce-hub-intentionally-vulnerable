import 'server-only';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { db, type SellerRow } from './db';

export const SESSION_COOKIE = 'mp_session';

export interface Session {
  sellerId: string;
  role: SellerRow['role'];
  displayName: string;
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const row = db()
    .prepare(
      `SELECT s.id AS sellerId, s.role AS role, s.display_name AS displayName
         FROM sessions ss JOIN sellers s ON s.id = ss.seller_id
        WHERE ss.token_hash = ? AND ss.expires_at > datetime('now')`,
    )
    .get(tokenHash) as Session | undefined;
  return row ?? null;
}

export class AuthError extends Error {
  constructor(readonly status: 401 | 403) {
    super(status === 401 ? 'sign-in required' : 'forbidden');
  }
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) throw new AuthError(401);
  return session;
}

export async function requireStaff(): Promise<Session> {
  const session = await requireSession();
  if (session.role !== 'staff') throw new AuthError(403);
  return session;
}

export function authErrorResponse(error: unknown): Response {
  if (error instanceof AuthError) return Response.json({ error: error.message }, { status: error.status });
  throw error;
}
