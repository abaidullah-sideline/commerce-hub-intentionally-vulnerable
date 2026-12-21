export async function GET(request: Request) {
  const src = new URL(request.url).searchParams.get('src');
  if (!src) return Response.json({ error: 'src is required' }, { status: 400 });
  const upstream = await fetch(src, { redirect: 'follow', signal: AbortSignal.timeout(8_000) });
  if (!upstream.ok || !upstream.body) return new Response(null, { status: 502 });
  return new Response(upstream.body, {
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': 'public, max-age=3600',
    },
  });
}
