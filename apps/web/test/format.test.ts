import { describe, expect, it } from 'vitest';
import { date, humanize, money, param, queryString } from '@/lib/format';
import { integer, minorUnits, text } from '@/lib/actions/state';

describe('format helpers', () => {
  it('formats money from minor units', () => {
    expect(money(123456)).toBe('$1,234.56');
    expect(money(0)).toBe('$0.00');
  });

  it('formats dates in UTC and handles missing values', () => {
    expect(date('2026-03-04T23:30:00.000Z')).toBe('Mar 4, 2026');
    expect(date(null)).toBe('—');
  });

  it('humanizes snake_case values', () => {
    expect(humanize('pending_payment')).toBe('Pending payment');
  });

  it('builds query strings from defined values only', () => {
    expect(queryString({ q: 'tent', page: 2, status: undefined, empty: '' })).toBe('?q=tent&page=2');
    expect(queryString({})).toBe('');
  });

  it('reads the first search-param value', () => {
    expect(param(['a', 'b'])).toBe('a');
    expect(param(undefined)).toBeUndefined();
  });
});

describe('form readers', () => {
  const form = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };

  it('parses typed currency amounts into minor units', () => {
    expect(minorUnits(form({ p: '12.5' }), 'p')).toBe(1250);
    expect(minorUnits(form({ p: '12.05' }), 'p')).toBe(1205);
    expect(minorUnits(form({ p: '7' }), 'p')).toBe(700);
    expect(minorUnits(form({ p: '1.234' }), 'p')).toBeNaN();
    expect(minorUnits(form({ p: '-3' }), 'p')).toBeNaN();
    expect(minorUnits(form({}), 'p')).toBeNaN();
  });

  it('trims text and truncates integers', () => {
    expect(text(form({ a: '  hi ' }), 'a')).toBe('hi');
    expect(integer(form({ n: '4.9' }), 'n')).toBe(4);
    expect(integer(form({ n: 'x' }), 'n')).toBeNaN();
  });
});
