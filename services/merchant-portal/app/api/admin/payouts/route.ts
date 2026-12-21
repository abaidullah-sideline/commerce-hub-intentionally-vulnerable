import { db } from '@/lib/db';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status') ?? 'scheduled';
  const rows = db()
    .prepare(
      `SELECT p.id, p.seller_id, s.display_name, s.payout_holder, s.payout_iban, p.amount_minor, p.status, p.scheduled_for
         FROM payouts p JOIN sellers s ON s.id = p.seller_id
        WHERE p.status = ?
        ORDER BY p.scheduled_for ASC
        LIMIT 500`,
    )
    .all(status);
  return Response.json({ items: rows });
}

export async function POST(request: Request) {
  const { payoutId, action } = (await request.json()) as { payoutId?: string; action?: string };
  if (typeof payoutId !== 'string' || (action !== 'hold' && action !== 'release')) {
    return Response.json({ error: 'payoutId and action (hold|release) are required' }, { status: 400 });
  }
  db()
    .prepare("UPDATE payouts SET status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(action === 'hold' ? 'held' : 'scheduled', payoutId);
  return Response.json({ ok: true });
}
