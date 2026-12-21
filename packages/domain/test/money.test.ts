import { describe, expect, it } from 'vitest';
import {
  addMoney,
  allocateProportionally,
  applyBasisPoints,
  DomainError,
  formatMoney,
  money,
  multiplyMoney,
  subtractMoney,
} from '../src/index.ts';

describe('money', () => {
  it('rejects fractional minor units', () => {
    expect(() => money(10.5)).toThrow(DomainError);
  });

  it('adds, subtracts and multiplies in minor units', () => {
    expect(addMoney(money(199), money(1)).amountMinor).toBe(200);
    expect(subtractMoney(money(199), money(200)).amountMinor).toBe(-1);
    expect(multiplyMoney(money(333), 3).amountMinor).toBe(999);
  });

  it('formats as currency', () => {
    expect(formatMoney(123456)).toBe('$1,234.56');
    expect(formatMoney(0)).toBe('$0.00');
  });
});

describe('applyBasisPoints', () => {
  it.each([
    [1000, 1000, 100],
    [999, 1000, 100], // 99.9 rounds half-up to 100
    [995, 1000, 100], // 99.5 rounds to 100
    [994, 1000, 99],
    [0, 2500, 0],
    [12345, 0, 0],
    [-1000, 1000, -100],
  ])('applies %i x %i bps = %i', (amount, bps, expected) => {
    expect(applyBasisPoints(amount, bps)).toBe(expected);
  });

  it('rejects negative or fractional rates', () => {
    expect(() => applyBasisPoints(100, -1)).toThrow(DomainError);
    expect(() => applyBasisPoints(100, 1.5)).toThrow(DomainError);
  });
});

describe('allocateProportionally', () => {
  it('always sums to the total', () => {
    const parts = allocateProportionally(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(parts).toEqual([34, 33, 33]);
  });

  it('respects weights', () => {
    expect(allocateProportionally(1000, [3000, 1000])).toEqual([750, 250]);
  });

  it('handles zero weights and empty input', () => {
    expect(allocateProportionally(50, [0, 0])).toEqual([0, 0]);
    expect(allocateProportionally(50, [])).toEqual([]);
  });

  it('is deterministic on ties', () => {
    expect(allocateProportionally(1, [1, 1])).toEqual([1, 0]);
  });
});
