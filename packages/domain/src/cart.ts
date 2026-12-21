import { DomainError } from './errors.ts';

export const MAX_LINE_QUANTITY = 20;
export const MAX_CART_LINES = 50;

export interface CartLine {
  id: string;
  variantId: string;
  quantity: number;
}

export interface Cart {
  id: string;
  userId: string | null;
  sessionKey: string | null;
  couponCode: string | null;
  lines: CartLine[];
  updatedAt: string;
}

export function assertLineQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    throw new DomainError('VALIDATION', `quantity must be between 1 and ${MAX_LINE_QUANTITY}`);
  }
}

export type CartMutation =
  | { kind: 'insert'; variantId: string; quantity: number }
  | { kind: 'update'; lineId: string; quantity: number };

/**
 * Decides how adding `quantity` of a variant changes the cart: either bump
 * an existing line (capped) or insert a new one, enforcing the line limit.
 */
export function planAddToCart(lines: readonly CartLine[], variantId: string, quantity: number): CartMutation {
  assertLineQuantity(quantity);
  const existing = lines.find((l) => l.variantId === variantId);
  if (existing) {
    const next = existing.quantity + quantity;
    if (next > MAX_LINE_QUANTITY) {
      throw new DomainError('VALIDATION', `at most ${MAX_LINE_QUANTITY} of one item per order`, {
        currentQuantity: existing.quantity,
      });
    }
    return { kind: 'update', lineId: existing.id, quantity: next };
  }
  if (lines.length >= MAX_CART_LINES) {
    throw new DomainError('VALIDATION', `a cart can hold at most ${MAX_CART_LINES} different items`);
  }
  return { kind: 'insert', variantId, quantity };
}

export interface MergeResult {
  /** Quantities to set on the destination cart, keyed by variant id. */
  quantities: Map<string, number>;
  /** Variants dropped because the merged cart would exceed the line limit. */
  dropped: string[];
}

/**
 * Merges a guest cart into a signed-in customer's cart when they log in.
 * Quantities for the same variant are summed and capped; the customer's
 * existing lines take priority when the line limit is reached.
 */
export function mergeCartLines(destination: readonly CartLine[], source: readonly CartLine[]): MergeResult {
  const quantities = new Map<string, number>();
  for (const line of destination) quantities.set(line.variantId, line.quantity);
  const dropped: string[] = [];
  for (const line of source) {
    const current = quantities.get(line.variantId);
    if (current !== undefined) {
      quantities.set(line.variantId, Math.min(MAX_LINE_QUANTITY, current + line.quantity));
    } else if (quantities.size < MAX_CART_LINES) {
      quantities.set(line.variantId, Math.min(MAX_LINE_QUANTITY, line.quantity));
    } else {
      dropped.push(line.variantId);
    }
  }
  return { quantities, dropped };
}
