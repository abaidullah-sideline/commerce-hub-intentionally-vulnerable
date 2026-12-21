import { describe, expect, it } from 'vitest';
import { lastForwardedHop, parseSetCookie } from '@/lib/set-cookie';

describe('parseSetCookie', () => {
  it('reads name, value and attributes', () => {
    expect(parseSetCookie('ch_session=abc.def; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict')).toEqual({
      name: 'ch_session',
      value: 'abc.def',
      path: '/',
      maxAge: 3600,
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
    });
  });

  it('defaults to lax, path / and no max-age', () => {
    expect(parseSetCookie('ch_csrf=t0k')).toMatchObject({ path: '/', maxAge: undefined, httpOnly: false, sameSite: 'lax' });
  });

  it('keeps "=" inside values', () => {
    expect(parseSetCookie('a=b=c; Path=/x')).toMatchObject({ name: 'a', value: 'b=c', path: '/x' });
  });

  it('rejects malformed headers', () => {
    expect(parseSetCookie('')).toBeNull();
    expect(parseSetCookie('=value')).toBeNull();
    expect(parseSetCookie('novalue')).toBeNull();
  });
});

describe('lastForwardedHop', () => {
  it('returns the nearest hop', () => {
    expect(lastForwardedHop('198.51.100.7, 127.0.0.1')).toBe('127.0.0.1');
    expect(lastForwardedHop('::1')).toBe('::1');
  });

  it('ignores empty or non-address values', () => {
    expect(lastForwardedHop(null)).toBeNull();
    expect(lastForwardedHop('')).toBeNull();
    expect(lastForwardedHop('10.0.0.1, not-an-ip')).toBeNull();
  });
});
