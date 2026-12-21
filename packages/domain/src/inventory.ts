import { DomainError } from './errors.ts';

export interface StockLevel {
  variantId: string;
  warehouseId: string;
  onHand: number;
  reserved: number;
  reorderPoint: number;
}

export const ADJUSTMENT_REASONS = [
  'receiving',
  'cycle_count',
  'damage',
  'shrinkage',
  'return_restock',
  'transfer_in',
  'transfer_out',
  'shipment',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

/** Reasons a person may record by hand from the admin console. Others are system-generated. */
export const MANUAL_ADJUSTMENT_REASONS: readonly AdjustmentReason[] = [
  'receiving',
  'cycle_count',
  'damage',
  'shrinkage',
  'transfer_in',
  'transfer_out',
];

export function available(level: Pick<StockLevel, 'onHand' | 'reserved'>): number {
  return Math.max(0, level.onHand - level.reserved);
}

export function isLowStock(level: StockLevel): boolean {
  return available(level) <= level.reorderPoint;
}

/** Validates a signed adjustment against the current level and returns the new on-hand count. */
export function applyAdjustment(level: StockLevel, delta: number, reason: AdjustmentReason): number {
  if (!Number.isInteger(delta) || delta === 0) {
    throw new DomainError('VALIDATION', 'adjustment must be a non-zero whole number');
  }
  const inbound: readonly AdjustmentReason[] = ['receiving', 'return_restock', 'transfer_in'];
  const outbound: readonly AdjustmentReason[] = ['damage', 'shrinkage', 'transfer_out', 'shipment'];
  if (inbound.includes(reason) && delta < 0) throw new DomainError('VALIDATION', `${reason} must increase stock`);
  if (outbound.includes(reason) && delta > 0) throw new DomainError('VALIDATION', `${reason} must decrease stock`);
  const next = level.onHand + delta;
  if (next < level.reserved) {
    throw new DomainError('CONFLICT', 'adjustment would leave less stock than is reserved for open orders', {
      onHand: level.onHand,
      reserved: level.reserved,
    });
  }
  return next;
}

export interface AllocationRequest {
  variantId: string;
  quantity: number;
}

export interface Allocation {
  variantId: string;
  warehouseId: string;
  quantity: number;
}

/**
 * Chooses a warehouse for each requested line. A line is fulfilled from a
 * single warehouse (no splitting), preferring warehouses in `priority`
 * order. Throws INSUFFICIENT_STOCK listing every line that cannot be served.
 */
export function allocateStock(
  requests: readonly AllocationRequest[],
  levels: readonly StockLevel[],
  priority: readonly string[],
): Allocation[] {
  const rank = (warehouseId: string) => {
    const i = priority.indexOf(warehouseId);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const remaining = new Map(levels.map((l) => [`${l.variantId}:${l.warehouseId}`, available(l)]));
  const allocations: Allocation[] = [];
  const shortages: { variantId: string; requested: number; available: number }[] = [];

  for (const req of requests) {
    const candidates = levels
      .filter((l) => l.variantId === req.variantId)
      .sort((a, b) => rank(a.warehouseId) - rank(b.warehouseId) || a.warehouseId.localeCompare(b.warehouseId));
    const chosen = candidates.find((l) => (remaining.get(`${l.variantId}:${l.warehouseId}`) ?? 0) >= req.quantity);
    if (!chosen) {
      const best = Math.max(0, ...candidates.map((l) => remaining.get(`${l.variantId}:${l.warehouseId}`) ?? 0));
      shortages.push({ variantId: req.variantId, requested: req.quantity, available: best });
      continue;
    }
    const key = `${chosen.variantId}:${chosen.warehouseId}`;
    remaining.set(key, (remaining.get(key) ?? 0) - req.quantity);
    allocations.push({ variantId: req.variantId, warehouseId: chosen.warehouseId, quantity: req.quantity });
  }

  if (shortages.length > 0) {
    throw new DomainError('INSUFFICIENT_STOCK', 'some items are no longer available in the requested quantity', {
      shortages,
    });
  }
  return allocations;
}
