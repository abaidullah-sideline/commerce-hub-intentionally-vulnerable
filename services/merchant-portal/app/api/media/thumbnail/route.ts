const MEDIA_HOSTS = new Set(['media.commerce-hub.test', 'cdn.commerce-hub.test']);

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('src');
  let target: URL;
  try {
    target = new URL(raw ?? '');
  } catch {
    return Response.json({ error: 'src must be an absolute URL' }, { status: 400 });
  }
  if (target.protocol !== 'https:' || !MEDIA_HOSTS.has(target.hostname)) {
    return Response.json({ error: 'unsupported media host' }, { status: 400 });
  }
  target.searchParams.set('w', '320');
  const upstream = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
  if (!upstream.ok || !upstream.body) return new Response(null, { status: 502 });
  return new Response(upstream.body, {
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'image/jpeg', 'cache-control': 'public, max-age=86400' },
  });
}
