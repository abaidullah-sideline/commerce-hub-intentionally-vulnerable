import { payoutHistory } from '@/lib/reports';
import { authErrorResponse, requireSession } from '@/lib/session';

export async function GET(request: Request) {
  let sellerId: string;
  try {
    sellerId = (await requireSession()).sellerId;
  } catch (error) {
    return authErrorResponse(error);
  }
  const params = new URL(request.url).searchParams;
  const items = payoutHistory(sellerId, { sort: params.get('sort') ?? undefined, direction: params.get('direction') ?? undefined });
  return Response.json({ items });
}
