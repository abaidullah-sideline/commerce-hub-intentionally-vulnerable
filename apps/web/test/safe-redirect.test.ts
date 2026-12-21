import { describe, expect, it } from 'vitest';
import { safeReturnTo } from '@/lib/safe-redirect';

describe('safeReturnTo', () => {
  it('keeps same-site paths with query and fragment', () => {
    expect(safeReturnTo('/account/orders?page=2#top')).toBe('/account/orders?page=2#top');
    expect(safeReturnTo('/checkout', '/x')).toBe('/checkout');
  });

  it.each([
    ['absolute URL', 'https://elsewhere.test/'],
    ['protocol-relative', '//elsewhere.test'],
    ['backslash host', '/\\elsewhere.test'],
    ['scheme', 'javascript:void(0)'],
    ['relative path', 'account'],
    ['embedded backslash', '/a\\b'],
    ['control character', '/a\nb'],
    ['empty', ''],
  ])('falls back for %s', (_label, value) => {
    expect(safeReturnTo(value, '/fallback')).toBe('/fallback');
  });

  it('falls back for non-strings and very long values', () => {
    expect(safeReturnTo(undefined, '/f')).toBe('/f');
    expect(safeReturnTo(['/a'], '/f')).toBe('/f');
    expect(safeReturnTo(`/${'a'.repeat(2_100)}`, '/f')).toBe('/f');
  });

  it('normalises dot segments without leaving the site', () => {
    expect(safeReturnTo('/a/../../b')).toBe('/b');
  });
});
