export interface ParsedSetCookie {
  name: string;
  value: string;
  path: string;
  maxAge: number | undefined;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
}

/** Parses one Set-Cookie header value as produced by the CommerceHub API. */
export function parseSetCookie(header: string): ParsedSetCookie | null {
  const [pair, ...attributes] = header.split(';').map((p) => p.trim());
  if (!pair) return null;
  const eq = pair.indexOf('=');
  if (eq <= 0) return null;
  const parsed: ParsedSetCookie = {
    name: pair.slice(0, eq),
    value: pair.slice(eq + 1),
    path: '/',
    maxAge: undefined,
    httpOnly: false,
    secure: false,
    sameSite: 'lax',
  };
  for (const attr of attributes) {
    const [rawKey, ...rest] = attr.split('=');
    const key = (rawKey ?? '').toLowerCase();
    const val = rest.join('=');
    if (key === 'path') parsed.path = val || '/';
    else if (key === 'max-age') parsed.maxAge = Number.isFinite(Number(val)) ? Number(val) : undefined;
    else if (key === 'httponly') parsed.httpOnly = true;
    else if (key === 'secure') parsed.secure = true;
    else if (key === 'samesite') parsed.sameSite = val.toLowerCase() === 'strict' ? 'strict' : val.toLowerCase() === 'none' ? 'none' : 'lax';
  }
  return parsed;
}

/** Takes the last hop of an X-Forwarded-For chain (the address added by the nearest proxy). */
export function lastForwardedHop(value: string | null): string | null {
  if (!value) return null;
  const hops = value.split(',').map((h) => h.trim()).filter(Boolean);
  const last = hops.at(-1);
  return last && /^[0-9a-fA-F:.]{2,45}$/.test(last) ? last : null;
}
