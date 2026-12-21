import { DomainError } from './errors.ts';

/**
 * Monetary amounts are always held as integer minor units (cents) to avoid
 * binary floating-point drift. CommerceHub currently trades in a single
 * currency; the field is kept so that reports and APIs stay explicit.
 */
export type CurrencyCode = 'USD';

export const DEFAULT_CURRENCY: CurrencyCode = 'USD';

export interface Money {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export const BASIS_POINTS_PER_UNIT = 10_000;

export function assertMinorUnits(value: number, label = 'amount'): void {
  if (!Number.isSafeInteger(value)) {
    throw new DomainError('VALIDATION', `${label} must be an integer number of minor units`);
  }
}

export function money(amountMinor: number, currency: CurrencyCode = DEFAULT_CURRENCY): Money {
  assertMinorUnits(amountMinor);
  return { amountMinor, currency };
}

export const zero = (currency: CurrencyCode = DEFAULT_CURRENCY): Money => money(0, currency);

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new DomainError('VALIDATION', `currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor - b.amountMinor, a.currency);
}

export function multiplyMoney(a: Money, quantity: number): Money {
  if (!Number.isSafeInteger(quantity)) {
    throw new DomainError('VALIDATION', 'quantity must be an integer');
  }
  return money(a.amountMinor * quantity, a.currency);
}

export function sumMinor(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/**
 * Applies a rate expressed in basis points (1/100th of a percent) to an
 * amount, rounding half away from zero to the nearest minor unit.
 */
export function applyBasisPoints(amountMinor: number, basisPoints: number): number {
  assertMinorUnits(amountMinor);
  if (!Number.isInteger(basisPoints) || basisPoints < 0) {
    throw new DomainError('VALIDATION', 'basis points must be a non-negative integer');
  }
  const sign = amountMinor < 0 ? -1 : 1;
  const raw = Math.abs(amountMinor) * basisPoints;
  return sign * Math.floor((raw + BASIS_POINTS_PER_UNIT / 2) / BASIS_POINTS_PER_UNIT);
}

/**
 * Splits `totalMinor` across `weights` proportionally using the largest
 * remainder method so that the parts always add back up to the total.
 * Ties are broken by original position to keep results deterministic.
 */
export function allocateProportionally(totalMinor: number, weights: readonly number[]): number[] {
  assertMinorUnits(totalMinor, 'total');
  if (weights.some((w) => !Number.isFinite(w) || w < 0)) {
    throw new DomainError('VALIDATION', 'weights must be non-negative numbers');
  }
  const weightSum = sumMinor(weights);
  if (weights.length === 0) return [];
  if (weightSum === 0 || totalMinor === 0) return weights.map(() => 0);

  const exact = weights.map((w) => (totalMinor * w) / weightSum);
  const floors = exact.map((x) => Math.floor(x));
  let remainder = totalMinor - sumMinor(floors);
  const order = exact
    .map((x, index) => ({ index, fraction: x - Math.floor(x) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    remainder -= 1;
  }
  return floors;
}

export function formatMoney(value: Money | number, locale = 'en-US'): string {
  const m = typeof value === 'number' ? money(value) : value;
  return new Intl.NumberFormat(locale, { style: 'currency', currency: m.currency }).format(m.amountMinor / 100);
}
