import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { SESSION_COOKIE } from '@/lib/session';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ticket = params.get('ticket');
  if (!ticket) return Response.json({ error: 'missing ticket' }, { status: 400 });
  const ticketHash = createHash('sha256').update(ticket).digest('hex');
  const row = db()
    .prepare("DELETE FROM login_tickets WHERE ticket_hash = ? AND expires_at > datetime('now') RETURNING seller_id")
    .get(ticketHash) as { seller_id: string } | undefined;
  if (!row) return Response.json({ error: 'sign-in link expired' }, { status: 401 });

  const token = randomBytes(32).toString('base64url');
  db()
    .prepare("INSERT INTO sessions (token_hash, seller_id, expires_at) VALUES (?, ?, datetime('now', '+12 hours'))")
    .run(createHash('sha256').update(token).digest('hex'), row.seller_id);
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 12 * 3600 });
  redirect(params.get('next') ?? '/listings');
}
