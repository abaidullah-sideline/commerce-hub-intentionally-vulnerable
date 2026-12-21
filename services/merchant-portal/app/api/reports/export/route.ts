import { cookies } from 'next/headers';
import { db } from '@/lib/db';
import { settlementLines, toCsv } from '@/lib/reports';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const sellerId = params.get('seller') ?? (await cookies()).get('mp_seller')?.value;
  if (!sellerId) return Response.json({ error: 'seller is required' }, { status: 400 });
  const exists = db().prepare('SELECT 1 FROM sellers WHERE id = ?').get(sellerId);
  if (!exists) return Response.json({ error: 'unknown seller' }, { status: 404 });
  const rows = settlementLines(sellerId, {
    from: params.get('from') ?? '1970-01-01',
    to: params.get('to') ?? '9999-12-31',
    sort: params.get('sort') ?? undefined,
    direction: params.get('direction') ?? undefined,
  });
  return new Response(toCsv(rows), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="settlements-${sellerId}.csv"` },
  });
}
