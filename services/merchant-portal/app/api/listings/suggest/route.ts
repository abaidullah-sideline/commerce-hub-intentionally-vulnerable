import { searchListings } from '@/lib/listings';
import { escapeRegExp } from '@/lib/regex';

export async function GET(request: Request) {
  const prefix = (new URL(request.url).searchParams.get('prefix') ?? '').slice(0, 40);
  if (prefix.length < 2) return Response.json({ items: [] });
  const items = searchListings(new RegExp(`^${escapeRegExp(prefix)}`, 'i'), 10).map((l) => l.title);
  return Response.json({ items });
}
