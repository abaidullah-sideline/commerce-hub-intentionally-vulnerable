import { DomainError } from './errors.ts';
import { allocateProportionally, applyBasisPoints, sumMinor } from './money.ts';

export const PROMOTION_KINDS = ['percent_off', 'amount_off', 'free_shipping'] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];

export interface Promotion {
  id: string;
  /** Null for automatic promotions; otherwise the coupon code a shopper enters. */
  code: string | null;
  name: string;
  kind: PromotionKind;
  /** Basis points for percent_off, minor units for amount_off, ignored for free_shipping. */
  value: number;
  minSubtotalMinor: number;
  /** When set, only lines in this category (or its descendants) are eligible. */
  categoryIds: readonly string[] | null;
  stackable: boolean;
  startsAt: string;
  endsAt: string | null;
  usageLimit: number | null;
  usageCount: number;
  active: boolean;
}

export const SHIPPING_METHODS = ['standard', 'express', 'pickup'] as const;
export type ShippingMethod = (typeof SHIPPING_METHODS)[number];

export interface ShippingOption {
  method: ShippingMethod;
  label: string;
  baseMinor: number;
  /** Subtotal (after discounts) at or above which the option becomes free. Null = never free. */
  freeOverMinor: number | null;
  estimatedDays: [number, number];
}

export const SHIPPING_OPTIONS: Readonly<Record<ShippingMethod, ShippingOption>> = {
  standard: { method: 'standard', label: 'Standard (3–5 days)', baseMinor: 599, freeOverMinor: 7_500, estimatedDays: [3, 5] },
  express: { method: 'express', label: 'Express (1–2 days)', baseMinor: 1_499, freeOverMinor: null, estimatedDays: [1, 2] },
  pickup: { method: 'pickup', label: 'Warehouse pickup', baseMinor: 0, freeOverMinor: null, estimatedDays: [1, 3] },
};

/**
 * Simulated sales-tax table keyed by region code. These rates are fabricated
 * for the synthetic dataset and must not be used for real tax calculation.
 */
export const SIMULATED_TAX_RATES_BPS: Readonly<Record<string, number>> = {
  NR: 625,
  ER: 700,
  SR: 450,
  WR: 825,
  CR: 0,
};

export function taxRateFor(region: string): number {
  const rate = SIMULATED_TAX_RATES_BPS[region.toUpperCase()];
  if (rate === undefined) throw new DomainError('VALIDATION', `unsupported shipping region: ${region}`);
  return rate;
}

export interface PricingLineInput {
  lineId: string;
  variantId: string;
  categoryId: string;
  unitPriceMinor: number;
  quantity: number;
}

export interface PricedLine extends PricingLineInput {
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
}

export interface AppliedPromotion {
  promotionId: string;
  code: string | null;
  name: string;
  kind: PromotionKind;
  discountMinor: number;
}

export interface PriceQuote {
  lines: PricedLine[];
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  shippingDiscountMinor: number;
  taxMinor: number;
  totalMinor: number;
  appliedPromotions: AppliedPromotion[];
  rejectedCode: { code: string; reason: string } | null;
}

export interface PricingContext {
  now: Date;
  promotions: readonly Promotion[];
  couponCode: string | null;
  shippingMethod: ShippingMethod | null;
  region: string | null;
  /** Maps a category id to itself plus all of its ancestors, used for category-scoped promotions. */
  categoryAncestry: ReadonlyMap<string, readonly string[]>;
}

export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Returns null when the promotion is usable at `now`, otherwise a human-readable reason. */
export function promotionUnavailableReason(promotion: Promotion, now: Date): string | null {
  if (!promotion.active) return 'promotion is not active';
  if (new Date(promotion.startsAt) > now) return 'promotion has not started';
  if (promotion.endsAt && new Date(promotion.endsAt) <= now) return 'promotion has expired';
  if (promotion.usageLimit !== null && promotion.usageCount >= promotion.usageLimit) return 'promotion usage limit reached';
  return null;
}

export function validatePromotionDefinition(p: Pick<Promotion, 'kind' | 'value' | 'minSubtotalMinor' | 'startsAt' | 'endsAt' | 'usageLimit'>): void {
  if (p.kind === 'percent_off' && (p.value <= 0 || p.value > 9_000)) {
    throw new DomainError('VALIDATION', 'percent discounts must be between 0.01% and 90%');
  }
  if (p.kind === 'amount_off' && p.value <= 0) {
    throw new DomainError('VALIDATION', 'amount discounts must be positive');
  }
  if (p.minSubtotalMinor < 0) throw new DomainError('VALIDATION', 'minimum subtotal cannot be negative');
  if (p.endsAt && new Date(p.endsAt) <= new Date(p.startsAt)) {
    throw new DomainError('VALIDATION', 'promotion must end after it starts');
  }
  if (p.usageLimit !== null && p.usageLimit < 1) throw new DomainError('VALIDATION', 'usage limit must be at least 1');
}

function eligibleLineIndexes(promotion: Promotion, lines: readonly PricingLineInput[], ctx: PricingContext): number[] {
  const scope = promotion.categoryIds;
  return lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => {
      if (!scope || scope.length === 0) return true;
      const ancestry = ctx.categoryAncestry.get(line.categoryId) ?? [line.categoryId];
      return ancestry.some((id) => scope.includes(id));
    })
    .map(({ index }) => index);
}

interface Candidate {
  promotion: Promotion;
  lineDiscounts: number[];
  freeShipping: boolean;
  total: number;
}

function evaluatePromotion(promotion: Promotion, lines: readonly PricingLineInput[], ctx: PricingContext): Candidate | null {
  const indexes = eligibleLineIndexes(promotion, lines, ctx);
  if (indexes.length === 0) return null;
  const eligibleSubtotals = indexes.map((i) => {
    const line = lines[i] as PricingLineInput;
    return line.unitPriceMinor * line.quantity;
  });
  const eligibleSubtotal = sumMinor(eligibleSubtotals);
  if (eligibleSubtotal < promotion.minSubtotalMinor) return null;

  const lineDiscounts = lines.map(() => 0);
  if (promotion.kind === 'free_shipping') {
    return { promotion, lineDiscounts, freeShipping: true, total: 0 };
  }
  const discount =
    promotion.kind === 'percent_off'
      ? applyBasisPoints(eligibleSubtotal, promotion.value)
      : Math.min(promotion.value, eligibleSubtotal);
  const parts = allocateProportionally(discount, eligibleSubtotals);
  indexes.forEach((lineIndex, k) => {
    lineDiscounts[lineIndex] = parts[k] ?? 0;
  });
  return { promotion, lineDiscounts, freeShipping: false, total: discount };
}

/**
 * Chooses the promotions to apply. Stackable promotions combine with each
 * other; at most one non-stackable promotion applies and it is used alone.
 * The combination giving the shopper the larger saving wins; ties favour the
 * stackable set, then the earlier-starting promotion.
 */
function selectPromotions(candidates: Candidate[]): Candidate[] {
  const stackable = candidates.filter((c) => c.promotion.stackable);
  const exclusive = candidates
    .filter((c) => !c.promotion.stackable)
    .sort((a, b) => b.total - a.total || a.promotion.startsAt.localeCompare(b.promotion.startsAt));
  const stackTotal = sumMinor(stackable.map((c) => c.total));
  const bestExclusive = exclusive[0];
  if (bestExclusive && bestExclusive.total > stackTotal) return [bestExclusive];
  return stackable.length > 0 ? stackable : bestExclusive ? [bestExclusive] : [];
}

export function shippingCostFor(method: ShippingMethod, discountedSubtotalMinor: number): number {
  const option = SHIPPING_OPTIONS[method];
  if (option.freeOverMinor !== null && discountedSubtotalMinor >= option.freeOverMinor) return 0;
  return option.baseMinor;
}

/**
 * Prices a set of lines. Pure and deterministic: the same inputs always
 * produce the same quote, which lets checkout re-price authoritatively and
 * compare against what the shopper saw.
 */
export function priceLines(lines: readonly PricingLineInput[], ctx: PricingContext): PriceQuote {
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new DomainError('VALIDATION', 'line quantity must be a positive integer');
    }
    if (!Number.isSafeInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) {
      throw new DomainError('VALIDATION', 'unit price must be a non-negative integer');
    }
  }

  const normalizedCode = ctx.couponCode ? normalizeCouponCode(ctx.couponCode) : null;
  let rejectedCode: PriceQuote['rejectedCode'] = null;
  const usable: Promotion[] = [];
  for (const promotion of ctx.promotions) {
    const isCoupon = promotion.code !== null;
    if (isCoupon && normalizeCouponCode(promotion.code as string) !== normalizedCode) continue;
    const reason = promotionUnavailableReason(promotion, ctx.now);
    if (reason) {
      if (isCoupon) rejectedCode = { code: normalizedCode as string, reason };
      continue;
    }
    usable.push(promotion);
  }
  if (normalizedCode && !rejectedCode && !usable.some((p) => p.code && normalizeCouponCode(p.code) === normalizedCode)) {
    rejectedCode = { code: normalizedCode, reason: 'code not recognised' };
  }

  const candidates = usable
    .map((p) => evaluatePromotion(p, lines, ctx))
    .filter((c): c is Candidate => c !== null);
  if (normalizedCode && !rejectedCode && !candidates.some((c) => c.promotion.code !== null)) {
    rejectedCode = { code: normalizedCode, reason: 'cart does not meet the promotion conditions' };
  }
  const selected = selectPromotions(candidates);

  const pricedLines: PricedLine[] = lines.map((line, i) => {
    const subtotalMinor = line.unitPriceMinor * line.quantity;
    const discountMinor = Math.min(
      subtotalMinor,
      sumMinor(selected.map((c) => c.lineDiscounts[i] ?? 0)),
    );
    return { ...line, subtotalMinor, discountMinor, totalMinor: subtotalMinor - discountMinor };
  });

  const subtotalMinor = sumMinor(pricedLines.map((l) => l.subtotalMinor));
  const discountMinor = sumMinor(pricedLines.map((l) => l.discountMinor));
  const discounted = subtotalMinor - discountMinor;

  const rawShipping = ctx.shippingMethod && lines.length > 0 ? shippingCostFor(ctx.shippingMethod, discounted) : 0;
  const freeShipping = selected.some((c) => c.freeShipping);
  const shippingDiscountMinor = freeShipping ? rawShipping : 0;
  const shippingMinor = rawShipping - shippingDiscountMinor;

  const taxMinor = ctx.region ? applyBasisPoints(discounted + shippingMinor, taxRateFor(ctx.region)) : 0;

  const appliedPromotions: AppliedPromotion[] = selected.map((c) => ({
    promotionId: c.promotion.id,
    code: c.promotion.code,
    name: c.promotion.name,
    kind: c.promotion.kind,
    discountMinor: c.freeShipping ? shippingDiscountMinor : c.total,
  }));

  return {
    lines: pricedLines,
    subtotalMinor,
    discountMinor,
    shippingMinor,
    shippingDiscountMinor,
    taxMinor,
    totalMinor: discounted + shippingMinor + taxMinor,
    appliedPromotions,
    rejectedCode,
  };
}
