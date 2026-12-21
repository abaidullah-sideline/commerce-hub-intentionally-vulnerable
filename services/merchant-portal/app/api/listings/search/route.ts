import { searchListings } from '@/lib/listings';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const q = params.get('q') ?? '';
  const flags = params.get('match') === 'exact' ? '' : 'i';
  const items = searchListings(new RegExp(q, flags), 50);
  return Response.json({ items });
}
