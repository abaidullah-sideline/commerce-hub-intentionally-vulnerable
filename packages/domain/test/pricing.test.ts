import { describe, expect, it } from 'vitest';
import { DomainError, priceLines, type PricingContext, type PricingLineInput, type Promotion } from '../src/index.ts';

const NOW = new Date('2026-06-15T12:00:00Z');

function promo(overrides: Partial<Promotion>): Promotion {
  return {
    id: 'promo_x',
    code: null,
    name: 'Promo',
    kind: 'percent_off',
    value: 1000,
    minSubtotalMinor: 0,
    categoryIds: null,
    stackable: true,
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: null,
    usageLimit: null,
    usageCount: 0,
    active: true,
    ...overrides,
  };
}

function ctx(overrides: Partial<PricingContext> = {}): PricingContext {
  return {
    now: NOW,
    promotions: [],
    couponCode: null,
    shippingMethod: null,
    region: null,
    categoryAncestry: new Map([
      ['cat_shirts', ['cat_shirts', 'cat_apparel']],
      ['cat_mugs', ['cat_mugs', 'cat_home']],
    ]),
    ...overrides,
  };
}

const lines: PricingLineInput[] = [
  { lineId: 'l1', variantId: 'v1', categoryId: 'cat_shirts', unitPriceMinor: 2500, quantity: 2 },
  { lineId: 'l2', variantId: 'v2', categoryId: 'cat_mugs', unitPriceMinor: 1200, quantity: 1 },
];

describe('priceLines', () => {
  it('prices without promotions, shipping or tax', () => {
    const q = priceLines(lines, ctx());
    expect(q.subtotalMinor).toBe(6200);
    expect(q.discountMinor).toBe(0);
    expect(q.totalMinor).toBe(6200);
  });

  it('applies an automatic percentage promotion across all lines', () => {
    const q = priceLines(lines, ctx({ promotions: [promo({ value: 1000 })] }));
    expect(q.discountMinor).toBe(620);
    expect(q.lines.map((l) => l.discountMinor)).toEqual([500, 120]);
    expect(q.appliedPromotions).toHaveLength(1);
  });

  it('limits category-scoped promotions to matching lines, including ancestor categories', () => {
    const q = priceLines(lines, ctx({ promotions: [promo({ value: 2000, categoryIds: ['cat_apparel'] })] }));
    expect(q.lines[0]?.discountMinor).toBe(1000);
    expect(q.lines[1]?.discountMinor).toBe(0);
  });

  it('enforces minimum subtotal against eligible lines only', () => {
    const p = promo({ kind: 'amount_off', value: 500, minSubtotalMinor: 5001, categoryIds: ['cat_apparel'] });
    expect(priceLines(lines, ctx({ promotions: [p] })).discountMinor).toBe(0);
    const p2 = { ...p, minSubtotalMinor: 5000 };
    expect(priceLines(lines, ctx({ promotions: [p2] })).discountMinor).toBe(500);
  });

  it('never discounts more than the eligible subtotal', () => {
    const q = priceLines(lines, ctx({ promotions: [promo({ kind: 'amount_off', value: 99_999 })] }));
    expect(q.discountMinor).toBe(6200);
    expect(q.totalMinor).toBe(0);
  });

  it('only applies coupons when the code is entered (case-insensitive)', () => {
    const coupon = promo({ id: 'c1', code: 'SPRING10', value: 1000 });
    expect(priceLines(lines, ctx({ promotions: [coupon] })).discountMinor).toBe(0);
    const q = priceLines(lines, ctx({ promotions: [coupon], couponCode: ' spring10 ' }));
    expect(q.discountMinor).toBe(620);
    expect(q.rejectedCode).toBeNull();
  });

  it('reports why a coupon was rejected', () => {
    const expired = promo({ code: 'OLD', endsAt: '2026-02-01T00:00:00Z' });
    expect(priceLines(lines, ctx({ promotions: [expired], couponCode: 'old' })).rejectedCode?.reason).toMatch(/expired/);
    expect(priceLines(lines, ctx({ promotions: [], couponCode: 'nope' })).rejectedCode?.reason).toMatch(/not recognised/);
    const capped = promo({ code: 'CAP', usageLimit: 3, usageCount: 3 });
    expect(priceLines(lines, ctx({ promotions: [capped], couponCode: 'CAP' })).rejectedCode?.reason).toMatch(/limit/);
    const notYet = promo({ code: 'SOON', startsAt: '2026-07-01T00:00:00Z' });
    expect(priceLines(lines, ctx({ promotions: [notYet], couponCode: 'SOON' })).rejectedCode?.reason).toMatch(/not started/);
    const minimum = promo({ code: 'BIG', minSubtotalMinor: 1_000_000 });
    expect(priceLines(lines, ctx({ promotions: [minimum], couponCode: 'BIG' })).rejectedCode?.reason).toMatch(/conditions/);
  });

  it('stacks stackable promotions but uses a better exclusive one alone', () => {
    const a = promo({ id: 'a', value: 500 });
    const b = promo({ id: 'b', kind: 'amount_off', value: 300 });
    const stacked = priceLines(lines, ctx({ promotions: [a, b] }));
    expect(stacked.discountMinor).toBe(310 + 300);
    const exclusive = promo({ id: 'x', value: 2500, stackable: false });
    const best = priceLines(lines, ctx({ promotions: [a, b, exclusive] }));
    expect(best.appliedPromotions.map((p) => p.promotionId)).toEqual(['x']);
    expect(best.discountMinor).toBe(1550);
  });

  it('charges shipping, waives it above the free threshold, and supports free-shipping promotions', () => {
    expect(priceLines(lines, ctx({ shippingMethod: 'standard' })).shippingMinor).toBe(599);
    const big = [{ ...lines[0]!, quantity: 3 }];
    expect(priceLines(big, ctx({ shippingMethod: 'standard' })).shippingMinor).toBe(0);
    expect(priceLines(big, ctx({ shippingMethod: 'express' })).shippingMinor).toBe(1499);
    const q = priceLines(lines, ctx({ shippingMethod: 'express', promotions: [promo({ kind: 'free_shipping', value: 0 })] }));
    expect(q.shippingMinor).toBe(0);
    expect(q.shippingDiscountMinor).toBe(1499);
  });

  it('computes simulated tax on discounted merchandise plus shipping', () => {
    const q = priceLines(lines, ctx({ shippingMethod: 'standard', region: 'WR' }));
    // (6200 + 599) * 8.25% = 560.9 -> 561
    expect(q.taxMinor).toBe(561);
    expect(q.totalMinor).toBe(6200 + 599 + 561);
  });

  it('rejects unknown regions and invalid quantities', () => {
    expect(() => priceLines(lines, ctx({ region: 'ZZ' }))).toThrow(DomainError);
    expect(() => priceLines([{ ...lines[0]!, quantity: 0 }], ctx())).toThrow(DomainError);
  });

  it('charges nothing for an empty cart', () => {
    const q = priceLines([], ctx({ shippingMethod: 'express', region: 'NR' }));
    expect(q.totalMinor).toBe(0);
  });
});
