import { createHash, randomBytes } from 'node:crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { db } from '@/lib/db';
import { sendVerificationEmail } from '@/lib/mailer';
import { isRateLimited } from '@/lib/rate-limit';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const client = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'unknown').split(',').at(-1)?.trim();
  if (isRateLimited(`verify:${client}`, 5, 60 * 60 * 1000) || isRateLimited(`verify:${email}`, 3, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many requests. Try again later.' });
  }
  const seller = db().prepare('SELECT id, verified_at FROM sellers WHERE email = ?').get(email) as { id: string; verified_at: string | null } | undefined;
  if (seller && !seller.verified_at) {
    const token = randomBytes(24).toString('base64url');
    db()
      .prepare("INSERT INTO verification_tokens (token_hash, seller_id, expires_at) VALUES (?, ?, datetime('now', '+2 days'))")
      .run(createHash('sha256').update(token).digest('hex'), seller.id);
    await sendVerificationEmail(email, token);
  }
  return res.status(202).json({ status: 'If the address needs verifying, a new email is on its way.' });
}
