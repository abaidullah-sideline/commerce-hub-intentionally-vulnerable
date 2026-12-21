import { describe, expect, it } from 'vitest';
import {
  allocateStock,
  allowedTransitions,
  applyAdjustment,
  assertOrderTransition,
  assertReturnEligible,
  available,
  computeRefund,
  DomainError,
  formatOrderNumber,
  isLowStock,
  mergeCartLines,
  nextTrackingEvent,
  paymentEffectOf,
  planAddToCart,
  releasesReservation,
  type ReturnableOrder,
  type StockLevel,
} from '../src/index.ts';

describe('order state machine', () => {
  it('lets only the system mark an order paid', () => {
    expect(() => assertOrderTransition('pending_payment', 'paid', 'customer')).toThrow(DomainError);
    expect(() => assertOrderTransition('pending_payment', 'paid', 'staff')).toThrow(DomainError);
    expect(() => assertOrderTransition('pending_payment', 'paid', 'system')).not.toThrow();
  });

  it('allows customers to cancel only before picking starts', () => {
    expect(allowedTransitions('paid', 'customer')).toEqual(['cancelled']);
    expect(allowedTransitions('picking', 'customer')).toEqual([]);
    expect(allowedTransitions('picking', 'staff')).toEqual(['shipped', 'cancelled']);
  });

  it('treats delivered and cancelled as terminal', () => {
    for (const actor of ['customer', 'staff', 'system'] as const) {
      expect(allowedTransitions('delivered', actor)).toEqual([]);
      expect(allowedTransitions('cancelled', actor)).toEqual([]);
    }
  });

  it('derives reservation and payment side effects', () => {
    expect(releasesReservation('picking', 'cancelled')).toBe(true);
    expect(releasesReservation('shipped', 'delivered')).toBe(false);
    expect(paymentEffectOf('shipped', 'authorized')).toBe('capture');
    expect(paymentEffectOf('cancelled', 'authorized')).toBe('void');
    expect(paymentEffectOf('cancelled', 'captured')).toBe('refund');
    expect(paymentEffectOf('cancelled', 'pending')).toBe('none');
  });

  it('walks simulated tracking events to delivery', () => {
    const seen: string[] = [];
    let e = nextTrackingEvent(null);
    while (e) {
      seen.push(e);
      e = nextTrackingEvent(e);
    }
    expect(seen.at(-1)).toBe('delivered');
    expect(seen).toHaveLength(5);
  });

  it('formats order numbers', () => {
    expect(formatOrderNumber(1)).toBe('CH-100001');
    expect(() => formatOrderNumber(0)).toThrow(DomainError);
  });
});

describe('inventory', () => {
  const level: StockLevel = { variantId: 'v1', warehouseId: 'w1', onHand: 10, reserved: 4, reorderPoint: 6 };

  it('computes availability and low stock', () => {
    expect(available(level)).toBe(6);
    expect(isLowStock(level)).toBe(true);
    expect(isLowStock({ ...level, reserved: 0 })).toBe(false);
  });

  it('validates adjustment direction and reserved floor', () => {
    expect(applyAdjustment(level, 5, 'receiving')).toBe(15);
    expect(() => applyAdjustment(level, -1, 'receiving')).toThrow(/increase/);
    expect(() => applyAdjustment(level, 1, 'damage')).toThrow(/decrease/);
    expect(() => applyAdjustment(level, -7, 'shrinkage')).toThrow(/reserved/);
    expect(applyAdjustment(level, -6, 'cycle_count')).toBe(4);
    expect(() => applyAdjustment(level, 0, 'cycle_count')).toThrow(DomainError);
  });

  it('allocates from the highest-priority warehouse with enough stock, without splitting lines', () => {
    const levels: StockLevel[] = [
      { variantId: 'v1', warehouseId: 'east', onHand: 3, reserved: 0, reorderPoint: 0 },
      { variantId: 'v1', warehouseId: 'west', onHand: 10, reserved: 0, reorderPoint: 0 },
    ];
    expect(allocateStock([{ variantId: 'v1', quantity: 2 }], levels, ['east', 'west'])[0]?.warehouseId).toBe('east');
    expect(allocateStock([{ variantId: 'v1', quantity: 5 }], levels, ['east', 'west'])[0]?.warehouseId).toBe('west');
  });

  it('reports every shortage at once', () => {
    const levels: StockLevel[] = [{ variantId: 'v1', warehouseId: 'w', onHand: 1, reserved: 0, reorderPoint: 0 }];
    try {
      allocateStock(
        [
          { variantId: 'v1', quantity: 2 },
          { variantId: 'v2', quantity: 1 },
        ],
        levels,
        ['w'],
      );
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe('INSUFFICIENT_STOCK');
      expect((e as DomainError).details?.shortages).toHaveLength(2);
    }
  });
});

describe('cart rules', () => {
  it('bumps existing lines and enforces the per-line cap', () => {
    const lines = [{ id: 'l1', variantId: 'v1', quantity: 19 }];
    expect(planAddToCart(lines, 'v1', 1)).toEqual({ kind: 'update', lineId: 'l1', quantity: 20 });
    expect(() => planAddToCart(lines, 'v1', 2)).toThrow(DomainError);
    expect(planAddToCart(lines, 'v2', 1)).toEqual({ kind: 'insert', variantId: 'v2', quantity: 1 });
    expect(() => planAddToCart(lines, 'v2', 21)).toThrow(DomainError);
  });

  it('merges guest carts, capping quantities', () => {
    const r = mergeCartLines(
      [{ id: 'a', variantId: 'v1', quantity: 15 }],
      [
        { id: 'b', variantId: 'v1', quantity: 10 },
        { id: 'c', variantId: 'v2', quantity: 2 },
      ],
    );
    expect(r.quantities.get('v1')).toBe(20);
    expect(r.quantities.get('v2')).toBe(2);
    expect(r.dropped).toEqual([]);
  });
});

describe('returns', () => {
  const order: ReturnableOrder = {
    status: 'delivered',
    deliveredAt: '2026-06-01T10:00:00Z',
    subtotalMinor: 6000,
    discountMinor: 600,
    shippingMinor: 599,
    taxMinor: 400,
    lines: [
      { orderLineId: 'ol1', quantity: 2, lineTotalMinor: 4500, isFinalSale: false, alreadyReturned: 0 },
      { orderLineId: 'ol2', quantity: 1, lineTotalMinor: 900, isFinalSale: true, alreadyReturned: 0 },
    ],
  };

  it('accepts eligible requests inside the window', () => {
    expect(() => assertReturnEligible(order, [{ orderLineId: 'ol1', quantity: 1 }], new Date('2026-06-20T00:00:00Z'))).not.toThrow();
  });

  it('rejects after the window, for final sale, over-quantity, and for undelivered orders', () => {
    const req = [{ orderLineId: 'ol1', quantity: 1 }];
    expect(() => assertReturnEligible(order, req, new Date('2026-07-02T00:00:00Z'))).toThrow(/window/);
    expect(() => assertReturnEligible(order, [{ orderLineId: 'ol2', quantity: 1 }], new Date('2026-06-02T00:00:00Z'))).toThrow(/final-sale/);
    expect(() => assertReturnEligible(order, [{ orderLineId: 'ol1', quantity: 3 }], new Date('2026-06-02T00:00:00Z'))).toThrow(/exceeds/);
    expect(() => assertReturnEligible({ ...order, status: 'shipped' }, req, new Date('2026-06-02T00:00:00Z'))).toThrow(/delivered/);
    expect(() => assertReturnEligible(order, [], new Date('2026-06-02T00:00:00Z'))).toThrow(/at least one/);
    expect(() => assertReturnEligible(order, [req[0]!, req[0]!], new Date('2026-06-02T00:00:00Z'))).toThrow(/once/);
  });

  it('accounts for units already returned', () => {
    const partly = { ...order, lines: [{ ...order.lines[0]!, alreadyReturned: 2 }] };
    expect(() => assertReturnEligible(partly, [{ orderLineId: 'ol1', quantity: 1 }], new Date('2026-06-02T00:00:00Z'))).toThrow(/exceeds/);
  });

  it('refunds paid price and proportional tax, but not shipping on a partial return', () => {
    const r = computeRefund(order, [{ orderLineId: 'ol1', quantity: 1 }], 'damaged');
    expect(r.merchandiseMinor).toBe(2250);
    // tax share: 400 * 2250 / 5400 = 166.67 -> largest remainder gives 167
    expect(r.taxMinor).toBe(167);
    expect(r.shippingMinor).toBe(0);
    expect(r.totalMinor).toBe(2250 + 167);
  });

  it('refunds shipping only for a full return with a merchant-fault reason', () => {
    const full = { ...order, lines: [order.lines[0]!] , subtotalMinor: 5000, discountMinor: 500 };
    expect(computeRefund(full, [{ orderLineId: 'ol1', quantity: 2 }], 'wrong_item').shippingMinor).toBe(599);
    expect(computeRefund(full, [{ orderLineId: 'ol1', quantity: 2 }], 'no_longer_needed').shippingMinor).toBe(0);
  });
});
