import { DomainError } from './errors.ts';
import { allocateProportionally, sumMinor } from './money.ts';

export const RETURN_WINDOW_DAYS = 30;

export const RETURN_STATUSES = ['requested', 'approved', 'rejected', 'received', 'refunded', 'cancelled'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const RETURN_REASONS = ['damaged', 'wrong_item', 'not_as_described', 'no_longer_needed', 'size_or_fit', 'other'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

/** Reasons where the merchant is at fault, so outbound shipping is refunded on a full return. */
const MERCHANT_FAULT_REASONS: readonly ReturnReason[] = ['damaged', 'wrong_item', 'not_as_described'];

const RETURN_TRANSITIONS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  requested: ['approved', 'rejected', 'cancelled'],
  approved: ['received', 'cancelled'],
  received: ['refunded'],
  rejected: [],
  refunded: [],
  cancelled: [],
};

export function assertReturnTransition(from: ReturnStatus, to: ReturnStatus): void {
  if (!RETURN_TRANSITIONS[from].includes(to)) {
    throw new DomainError('INVALID_TRANSITION', `return cannot move from ${from} to ${to}`, { from, to });
  }
}

export interface ReturnableOrderLine {
  orderLineId: string;
  quantity: number;
  lineTotalMinor: number;
  isFinalSale: boolean;
  /** Units already covered by open or completed returns (excludes rejected/cancelled). */
  alreadyReturned: number;
}

export interface ReturnableOrder {
  status: string;
  deliveredAt: string | null;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  lines: readonly ReturnableOrderLine[];
}

export interface RequestedReturnLine {
  orderLineId: string;
  quantity: number;
}

export function returnDeadline(deliveredAt: string): Date {
  const d = new Date(deliveredAt);
  return new Date(d.getTime() + RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

/** Validates a return request against the order and throws NOT_ELIGIBLE / VALIDATION when it fails. */
export function assertReturnEligible(order: ReturnableOrder, requested: readonly RequestedReturnLine[], now: Date): void {
  if (order.status !== 'delivered' || !order.deliveredAt) {
    throw new DomainError('NOT_ELIGIBLE', 'only delivered orders can be returned');
  }
  if (now > returnDeadline(order.deliveredAt)) {
    throw new DomainError('NOT_ELIGIBLE', `the ${RETURN_WINDOW_DAYS}-day return window has closed`);
  }
  if (requested.length === 0) throw new DomainError('VALIDATION', 'select at least one item to return');
  const seen = new Set<string>();
  for (const req of requested) {
    if (seen.has(req.orderLineId)) throw new DomainError('VALIDATION', 'each item may appear only once');
    seen.add(req.orderLineId);
    const line = order.lines.find((l) => l.orderLineId === req.orderLineId);
    if (!line) throw new DomainError('VALIDATION', 'item does not belong to this order');
    if (line.isFinalSale) throw new DomainError('NOT_ELIGIBLE', 'final-sale items cannot be returned');
    if (!Number.isInteger(req.quantity) || req.quantity < 1) {
      throw new DomainError('VALIDATION', 'return quantity must be a positive whole number');
    }
    const remaining = line.quantity - line.alreadyReturned;
    if (req.quantity > remaining) {
      throw new DomainError('NOT_ELIGIBLE', 'return quantity exceeds the quantity still eligible', {
        orderLineId: line.orderLineId,
        remaining,
      });
    }
  }
}

export interface RefundBreakdown {
  merchandiseMinor: number;
  taxMinor: number;
  shippingMinor: number;
  totalMinor: number;
}

/**
 * Computes the refund for a return. Merchandise is refunded at the price
 * actually paid (after discounts), tax proportionally to that merchandise,
 * and shipping only when the whole order comes back for a merchant-fault
 * reason.
 */
export function computeRefund(
  order: ReturnableOrder,
  requested: readonly RequestedReturnLine[],
  reason: ReturnReason,
): RefundBreakdown {
  const perLine = requested.map((req) => {
    const line = order.lines.find((l) => l.orderLineId === req.orderLineId);
    if (!line) throw new DomainError('VALIDATION', 'item does not belong to this order');
    return Math.floor((line.lineTotalMinor * req.quantity) / line.quantity);
  });
  const merchandiseMinor = sumMinor(perLine);
  const netMerchandise = order.subtotalMinor - order.discountMinor;
  const taxShare = netMerchandise > 0 ? allocateProportionally(order.taxMinor, [merchandiseMinor, netMerchandise - merchandiseMinor])[0] ?? 0 : 0;

  const unitsOrdered = sumMinor(order.lines.map((l) => l.quantity));
  const unitsReturnedOverall =
    sumMinor(order.lines.map((l) => l.alreadyReturned)) + sumMinor(requested.map((r) => r.quantity));
  const fullReturn = unitsReturnedOverall >= unitsOrdered;
  const shippingMinor = fullReturn && MERCHANT_FAULT_REASONS.includes(reason) ? order.shippingMinor : 0;

  return {
    merchandiseMinor,
    taxMinor: taxShare,
    shippingMinor,
    totalMinor: merchandiseMinor + taxShare + shippingMinor,
  };
}

export function formatReturnNumber(sequence: number): string {
  return `RMA-${String(sequence + 50_000).padStart(6, '0')}`;
}
