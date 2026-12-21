import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { newId, nextSequenceValue, withTransaction } from '@commerce-hub/db';
import {
  DomainError,
  formatOrderNumber,
  SHIPPING_OPTIONS,
  SIMULATED_PAYMENT_METHODS,
  SIMULATED_REVIEW_DELAY_MS,
  SIMULATED_TAX_RATES_BPS,
  type PriceQuote,
  type ShipTo,
} from '@commerce-hub/domain';
import type { CheckoutOptionsDto, CheckoutQuoteRequest, OrderDetailDto, PlaceOrderRequest, QuoteDto } from '@commerce-hub/contracts';
import type { JobQueue } from '../../adapters/job-queue.ts';
import type { PaymentGateway } from '../../adapters/payment-gateway.ts';
import type { Clock } from '../../platform/clock.ts';
import { one, run } from '../../platform/sql.ts';
import type { AccountService } from '../account/service.ts';
import { toPricingLine, type CartService, type DetailedCartLine } from '../cart/service.ts';
import type { InventoryService } from '../inventory/service.ts';
import type { NotificationService } from '../notifications/service.ts';
import type { OrderService } from '../orders/service.ts';
import type { PricingService } from '../pricing/service.ts';

const REGION_LABELS: Record<string, string> = {
  NR: 'Northern Region',
  ER: 'Eastern Region',
  SR: 'Southern Region',
  WR: 'Western Region',
  CR: 'Central Region',
};

export interface CheckoutDeps {
  cart: CartService;
  pricing: PricingService;
  inventory: InventoryService;
  orders: OrderService;
  account: AccountService;
  payments: PaymentGateway;
  notifications: NotificationService;
  jobs: JobQueue;
  clock: Clock;
}

const stripLines = ({ lines: _lines, ...totals }: PriceQuote): QuoteDto => totals;

export class CheckoutService {
  private readonly db: DatabaseSync;
  private readonly d: CheckoutDeps;

  constructor(db: DatabaseSync, deps: CheckoutDeps) {
    this.db = db;
    this.d = deps;
  }

  options(userId: string): CheckoutOptionsDto {
    return {
      shippingOptions: Object.values(SHIPPING_OPTIONS).map((o) => ({ method: o.method, label: o.label, baseMinor: o.baseMinor, freeOverMinor: o.freeOverMinor })),
      regions: Object.keys(SIMULATED_TAX_RATES_BPS).map((code) => ({ code, label: REGION_LABELS[code] ?? code })),
      paymentMethods: SIMULATED_PAYMENT_METHODS.map((m) => ({ token: m.token, label: m.label })),
      addresses: this.d.account.addresses(userId),
    };
  }

  private resolveShipTo(userId: string, destination: CheckoutQuoteRequest['destination']): ShipTo {
    if ('addressId' in destination) {
      const a = this.d.account.address(userId, destination.addressId);
      return { recipientName: a.recipientName, line1: a.line1, line2: a.line2, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country };
    }
    const a = destination.address;
    return { recipientName: a.recipientName, line1: a.line1, line2: a.line2 ?? null, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country };
  }

  private price(lines: DetailedCartLine[], couponCode: string | null, request: CheckoutQuoteRequest, shipTo: ShipTo): PriceQuote {
    return this.d.pricing.quote({ lines: lines.map(toPricingLine), couponCode, shippingMethod: request.shippingMethod, region: shipTo.region });
  }

  quote(userId: string, request: CheckoutQuoteRequest): QuoteDto {
    const cart = this.d.cart.checkoutCart(userId);
    const shipTo = this.resolveShipTo(userId, request.destination);
    return stripLines(this.price(cart.lines, cart.couponCode, request, shipTo));
  }

  /**
   * Places an order from the customer's cart.
   *
   * 1. In one transaction: claim the idempotency key, re-price the cart
   *    authoritatively, reserve stock, create the order (pending payment)
   *    and empty the cart.
   * 2. Ask the (simulated) provider to authorise payment.
   * 3. In a second transaction: record the outcome. Approved orders become
   *    `paid`; held ones wait for reconciliation; declined ones are
   *    cancelled, their stock released and the cart restored.
   *
   * Replaying the same Idempotency-Key with the same body returns the
   * original order instead of charging twice.
   */
  async placeOrder(userId: string, request: PlaceOrderRequest, idempotencyKey: string): Promise<OrderDetailDto> {
    const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
    const now = this.d.clock.now().toISOString();

    const prepared = withTransaction(this.db, () => {
      const existing = one<{ request_hash: string; order_id: string | null }>(
        this.db,
        'SELECT request_hash, order_id FROM idempotency_keys WHERE user_id = ? AND key = ?',
        userId,
        idempotencyKey,
      );
      if (existing) {
        if (existing.request_hash !== requestHash) throw new DomainError('CONFLICT', 'Idempotency-Key was already used for a different request');
        if (!existing.order_id) throw new DomainError('CONFLICT', 'this order is still being processed');
        return { kind: 'replay', orderId: existing.order_id } as const;
      }

      const cart = this.d.cart.checkoutCart(userId);
      const shipTo = this.resolveShipTo(userId, request.destination);
      const quote = this.price(cart.lines, cart.couponCode, request, shipTo);
      if (quote.totalMinor !== request.expectedTotalMinor) {
        throw new DomainError('CONFLICT', 'prices or promotions changed; please review the updated total', { totalMinor: quote.totalMinor });
      }
      if (cart.couponCode && quote.rejectedCode) {
        throw new DomainError('VALIDATION', `code ${quote.rejectedCode.code} can no longer be used: ${quote.rejectedCode.reason}`);
      }

      const allocations = this.d.inventory.reserve(cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })));
      const warehouseFor = new Map(allocations.map((a) => [a.variantId, a.warehouseId]));
      const orderId = newId('ord');
      const number = formatOrderNumber(nextSequenceValue(this.db, 'order_sequence'));
      const byLine = new Map(cart.lines.map((l) => [l.id, l]));
      const couponPromotionIds = quote.appliedPromotions.filter((p) => p.code !== null).map((p) => p.promotionId);
      this.d.pricing.recordUsage(couponPromotionIds);

      this.d.orders.repo.insert(
        {
          id: orderId,
          number,
          userId,
          status: 'pending_payment',
          paymentStatus: 'pending',
          subtotalMinor: quote.subtotalMinor,
          discountMinor: quote.discountMinor,
          shippingMinor: quote.shippingMinor,
          taxMinor: quote.taxMinor,
          totalMinor: quote.totalMinor,
          shippingMethod: request.shippingMethod,
          shipTo,
          promotionCodes: quote.appliedPromotions.map((p) => p.code).filter((c): c is string => c !== null),
          placedAt: now,
        },
        quote.lines.map((priced) => {
          const line = byLine.get(priced.lineId) as DetailedCartLine;
          return {
            variantId: line.variantId,
            warehouseId: warehouseFor.get(line.variantId) as string,
            sku: line.sku,
            productName: line.productName,
            variantTitle: line.variantTitle,
            isFinalSale: line.isFinalSale,
            quantity: priced.quantity,
            unitPriceMinor: priced.unitPriceMinor,
            discountMinor: priced.discountMinor,
            lineTotalMinor: priced.totalMinor,
          };
        }),
      );
      this.d.orders.repo.recordEvent(orderId, 'status_changed', null, 'pending_payment', 'Order placed', userId, now);
      run(
        this.db,
        'INSERT INTO idempotency_keys (user_id, key, request_hash, order_id, created_at) VALUES (?, ?, ?, ?, ?)',
        userId,
        idempotencyKey,
        requestHash,
        orderId,
        now,
      );
      this.d.cart.clear(cart.cartId);
      return {
        kind: 'created',
        orderId,
        number,
        totalMinor: quote.totalMinor,
        couponCode: cart.couponCode,
        restoreLines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
      } as const;
    });

    if (prepared.kind === 'replay') {
      const row = this.d.orders.repo.byId(prepared.orderId);
      if (!row) throw new DomainError('NOT_FOUND', 'order not found');
      return this.d.orders.detail(row, 'customer');
    }

    const auth = await this.d.payments.authorize({ amountMinor: prepared.totalMinor, token: request.paymentToken, orderNumber: prepared.number });
    const settledAt = this.d.clock.now().toISOString();

    withTransaction(this.db, () => {
      const repo = this.d.orders.repo;
      if (auth.status === 'succeeded') {
        repo.recordPayment(prepared.orderId, auth.providerRef, 'authorization', 'succeeded', prepared.totalMinor, settledAt);
        repo.updateStatus(prepared.orderId, 'pending_payment', 'paid', 'authorized', settledAt, null);
        repo.recordEvent(prepared.orderId, 'status_changed', 'pending_payment', 'paid', 'Payment authorised', null, settledAt);
        this.d.notifications.notifyUser(userId, 'order_confirmed', { orderNumber: prepared.number, total: prepared.totalMinor });
      } else if (auth.status === 'pending') {
        repo.recordPayment(prepared.orderId, auth.providerRef, 'authorization', 'pending', prepared.totalMinor, settledAt);
        repo.recordEvent(prepared.orderId, 'payment_review', null, null, 'Payment held for review', null, settledAt);
        this.d.jobs.enqueue('payment.reconcile', { orderId: prepared.orderId }, { delayMs: SIMULATED_REVIEW_DELAY_MS, dedupeKey: `reconcile:${prepared.orderId}` });
      } else {
        repo.recordPayment(prepared.orderId, auth.providerRef, 'authorization', 'failed', prepared.totalMinor, settledAt);
        repo.updateStatus(prepared.orderId, 'pending_payment', 'cancelled', 'failed', settledAt, null);
        repo.recordEvent(prepared.orderId, 'status_changed', 'pending_payment', 'cancelled', auth.declineReason ?? 'Payment declined', null, settledAt);
        const lines = repo.lines(prepared.orderId);
        this.d.inventory.release(lines.map((l) => ({ variantId: l.variant_id, warehouseId: l.warehouse_id, quantity: l.quantity })));
        this.d.cart.restore(userId, prepared.restoreLines, prepared.couponCode);
      }
    });

    if (auth.status === 'declined') {
      throw new DomainError('PAYMENT_DECLINED', 'your payment was declined; your cart has been restored so you can try another method', {
        orderNumber: prepared.number,
      });
    }
    return this.d.orders.detailForUser(userId, prepared.number);
  }
}
