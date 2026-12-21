import { createHash, randomBytes } from 'node:crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { db } from '@/lib/db';
import { sendSignInEmail } from '@/lib/mailer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const seller = db().prepare('SELECT id FROM sellers WHERE email = ?').get(email) as { id: string } | undefined;
  if (seller) {
    const ticket = randomBytes(24).toString('base64url');
    db()
      .prepare("INSERT INTO login_tickets (ticket_hash, seller_id, expires_at) VALUES (?, ?, datetime('now', '+20 minutes'))")
      .run(createHash('sha256').update(ticket).digest('hex'), seller.id);
    await sendSignInEmail(email, ticket);
  }
  return res.status(202).json({ status: 'If the address is registered, a sign-in link is on its way.' });
}
