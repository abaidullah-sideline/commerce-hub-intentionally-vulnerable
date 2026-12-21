import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '@commerce-hub/db';
import {
  allowedTransitions,
  assertOrderTransition,
  consumesReservation,
  DomainError,
  paymentEffectOf,
  releasesReservation,
  returnDeadline,
  type OrderStatus,
  type PaymentStatus,
  type ShipTo,
  type TransitionActor,
} from '@commerce-hub/domain';
import type { AdminOrderDetailDto, AdminOrderSummaryDto, OrderDetailDto, OrderSummaryDto, Page } from '@commerce-hub/contracts';
import type { AuditLog } from '../../adapters/audit-log.ts';
import type { JobQueue } from '../../adapters/job-queue.ts';
import type { PaymentGateway } from '../../adapters/payment-gateway.ts';
import type { Clock } from '../../platform/clock.ts';
import { offsetFor } from '../../platform/http.ts';
import { one, run } from '../../platform/sql.ts';
import type { InventoryService } from '../inventory/service.ts';
import type { NotificationService } from '../notifications/service.ts';
import { OrderRepository, type OrderRow } from './repository.ts';

const PAYMENT_STATUS_AFTER: Record<'capture' | 'void' | 'refund', PaymentStatus> = {
  capture: 'captured',
  void: 'voided',
  refund: 'refunded',
};

export class OrderService {
  readonly repo: OrderRepository;
  private readonly db: DatabaseSync;
  private readonly inventory: InventoryService;
  private readonly payments: PaymentGateway;
  private readonly notifications: NotificationService;
  private readonly jobs: JobQueue;
  private readonly audit: AuditLog;
  private readonly clock: Clock;

  constructor(
    db: DatabaseSync,
    deps: { inventory: InventoryService; payments: PaymentGateway; notifications: NotificationService; jobs: JobQueue; audit: AuditLog; clock: Clock },
  ) {
    this.db = db;
    this.repo = new OrderRepository(db);
    this.inventory = deps.inventory;
    this.payments = deps.payments;
    this.notifications = deps.notifications;
    this.jobs = deps.jobs;
    this.audit = deps.audit;
    this.clock = deps.clock;
  }

  /* ------------------------------------------------------------ queries */

  private summary(row: OrderRow & { item_count: number }): OrderSummaryDto {
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      paymentStatus: row.payment_status,
      totalMinor: row.total_minor,
      itemCount: row.item_count ?? 0,
      placedAt: row.placed_at,
    };
  }

  detail(row: OrderRow, actor: TransitionActor): OrderDetailDto {
    const lines = this.repo.lines(row.id);
    const delivered = row.status === 'delivered' && row.delivered_at !== null;
    const deadline = delivered ? returnDeadline(row.delivered_at as string) : null;
    const windowOpen = deadline !== null && this.clock.now() <= deadline;
    return {
      ...this.summary({ ...row, item_count: lines.reduce((n, l) => n + l.quantity, 0) }),
      subtotalMinor: row.subtotal_minor,
      discountMinor: row.discount_minor,
      shippingMinor: row.shipping_minor,
      taxMinor: row.tax_minor,
      refundedMinor: row.refunded_minor,
      shippingMethod: row.shipping_method,
      shipTo: JSON.parse(row.ship_to_json) as ShipTo,
      promotionCodes: row.promotion_codes ? row.promotion_codes.split(',') : [],
      deliveredAt: row.delivered_at,
      returnDeadline: deadline ? deadline.toISOString() : null,
      lines: lines.map((l) => ({
        id: l.id,
        sku: l.sku,
        productName: l.product_name,
        variantTitle: l.variant_title,
        quantity: l.quantity,
        unitPriceMinor: l.unit_price_minor,
        discountMinor: l.discount_minor,
        lineTotalMinor: l.line_total_minor,
        isFinalSale: l.is_final_sale === 1,
        returnableQuantity: windowOpen && l.is_final_sale !== 1 ? Math.max(0, l.quantity - l.returned_quantity) : 0,
      })),
      events: this.repo.events(row.id).map((e) => ({ type: e.type, fromStatus: e.from_status, toStatus: e.to_status, note: e.note, createdAt: e.created_at })),
      allowedActions: allowedTransitions(row.status, actor),
    };
  }

  listForUser(userId: string, page: number, pageSize: number): Page<OrderSummaryDto> {
    const { rows, total } = this.repo.listForUser(userId, pageSize, offsetFor(page, pageSize));
    return { items: rows.map((r) => this.summary(r)), page, pageSize, total };
  }

  detailForUser(userId: string, number: string): OrderDetailDto {
    const row = this.repo.byNumberForUser(number, userId);
    if (!row) throw new DomainError('NOT_FOUND', 'order not found');
    return this.detail(row, 'customer');
  }

  adminList(query: { status?: OrderStatus | undefined; q?: string | undefined; page: number; pageSize: number }): Page<AdminOrderSummaryDto> {
    const { rows, total } = this.repo.adminList({ status: query.status, q: query.q, limit: query.pageSize, offset: offsetFor(query.page, query.pageSize) });
    return {
      items: rows.map((r) => ({ ...this.summary(r), customerName: r.customer_name, customerEmail: r.customer_email })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  adminDetail(number: string): AdminOrderDetailDto {
    const row = this.repo.byNumber(number);
    if (!row) throw new DomainError('NOT_FOUND', 'order not found');
    const customer = one<{ id: string; full_name: string; email: string }>(this.db, 'SELECT id, full_name, email FROM users WHERE id = ?', row.user_id);
    return {
      ...this.detail(row, 'staff'),
      customer: { id: row.user_id, fullName: customer?.full_name ?? '', email: customer?.email ?? '' },
      payments: this.repo.payments(row.id).map((p) => ({ kind: p.kind, status: p.status, amountMinor: p.amount_minor, createdAt: p.created_at })),
    };
  }

  /**
   * Settles an authorisation that the provider held for review. Idempotent:
   * repeated or late notifications for an order that has moved on are ignored.
   */
  resolvePendingPayment(providerRef: string, outcome: 'succeeded' | 'declined'): 'applied' | 'ignored' {
    return withTransaction(this.db, () => {
      const payment = one<{ order_id: string }>(
        this.db,
        "SELECT order_id FROM payments WHERE provider_ref = ? AND kind = 'authorization' AND status = 'pending'",
        providerRef,
      );
      if (!payment) return 'ignored';
      const row = this.repo.byId(payment.order_id);
      if (!row || row.status !== 'pending_payment') return 'ignored';
      const now = this.clock.now().toISOString();
      run(
        this.db,
        "UPDATE payments SET status = ? WHERE provider_ref = ? AND kind = 'authorization' AND status = 'pending'",
        outcome === 'succeeded' ? 'succeeded' : 'failed',
        providerRef,
      );
      if (outcome === 'succeeded') {
        assertOrderTransition(row.status, 'paid', 'system');
        this.repo.updateStatus(row.id, 'pending_payment', 'paid', 'authorized', now, null);
        this.repo.recordEvent(row.id, 'status_changed', 'pending_payment', 'paid', 'Payment approved after review', null, now);
        this.notifications.notifyUser(row.user_id, 'order_confirmed', { orderNumber: row.number, total: row.total_minor });
      } else {
        assertOrderTransition(row.status, 'cancelled', 'system');
        this.repo.updateStatus(row.id, 'pending_payment', 'cancelled', 'failed', now, null);
        this.repo.recordEvent(row.id, 'status_changed', 'pending_payment', 'cancelled', 'Payment declined after review', null, now);
        this.inventory.release(this.repo.lines(row.id).map((l) => ({ variantId: l.variant_id, warehouseId: l.warehouse_id, quantity: l.quantity })));
        this.notifications.notifyUser(row.user_id, 'order_cancelled', { orderNumber: row.number });
      }
      return 'applied';
    });
  }

  /* ----------------------------------------------------------- commands */

  async cancelByCustomer(userId: string, number: string): Promise<OrderDetailDto> {
    const row = this.repo.byNumberForUser(number, userId);
    if (!row) throw new DomainError('NOT_FOUND', 'order not found');
    await this.transition(row, 'cancelled', 'customer', userId, 'Cancelled by customer');
    return this.detailForUser(userId, number);
  }

  async transitionByStaff(actorId: string, number: string, to: OrderStatus, note: string | null): Promise<AdminOrderDetailDto> {
    const row = this.repo.byNumber(number);
    if (!row) throw new DomainError('NOT_FOUND', 'order not found');
    await this.transition(row, to, 'staff', actorId, note);
    return this.adminDetail(number);
  }

  /**
   * Applies a status change and its side effects: payment capture, void or
   * refund; reservation release or consumption; tracking; notifications.
   * The provider call happens first, then all local changes commit in one
   * transaction guarded by the order's previous status.
   */
  private async transition(row: OrderRow, to: OrderStatus, actor: TransitionActor, actorId: string | null, note: string | null): Promise<void> {
    assertOrderTransition(row.status, to, actor);
    const effect = paymentEffectOf(to, row.payment_status);
    const providerRef = this.repo.authorizationRef(row.id);
    let paymentStatus: PaymentStatus = row.payment_status;
    let refundAmount = 0;

    if (effect !== 'none') {
      if (!providerRef) throw new DomainError('CONFLICT', 'order has no payment authorisation on record');
      if (effect === 'capture') {
        const result = await this.payments.capture(providerRef, row.total_minor);
        if (result.status !== 'succeeded') throw new DomainError('PAYMENT_DECLINED', 'payment capture failed; the order was not shipped');
      } else if (effect === 'void') {
        await this.payments.void(providerRef);
      } else {
        refundAmount = row.total_minor - row.refunded_minor;
        if (refundAmount > 0) await this.payments.refund(providerRef, refundAmount);
      }
      paymentStatus = PAYMENT_STATUS_AFTER[effect];
    } else if (to === 'cancelled' && row.payment_status === 'pending') {
      paymentStatus = 'voided';
    }

    const now = this.clock.now().toISOString();
    withTransaction(this.db, () => {
      const changed = this.repo.updateStatus(row.id, row.status, to, paymentStatus, now, to === 'delivered' ? now : null);
      if (!changed) throw new DomainError('CONFLICT', 'the order was updated by someone else; reload and try again');

      const movements = this.repo.lines(row.id).map((l) => ({ variantId: l.variant_id, warehouseId: l.warehouse_id, quantity: l.quantity }));
      if (releasesReservation(row.status, to)) this.inventory.release(movements);
      if (consumesReservation(to)) this.inventory.consume(movements, row.id, actorId);

      if (effect !== 'none' && providerRef) {
        const kind = effect === 'capture' ? 'capture' : effect === 'void' ? 'void' : 'refund';
        this.repo.recordPayment(row.id, providerRef, kind, 'succeeded', effect === 'refund' ? refundAmount : row.total_minor, now);
        if (effect === 'refund' && refundAmount > 0) {
          this.repo.addRefund(row.id, refundAmount, now);
        }
      }
      this.repo.recordEvent(row.id, 'status_changed', row.status, to, note, actorId, now);

      if (to === 'shipped') {
        this.notifications.notifyUser(row.user_id, 'order_shipped', { orderNumber: row.number, shippingMethod: row.shipping_method });
        this.jobs.enqueue('shipment.track', { orderId: row.id }, { delayMs: 60_000, dedupeKey: `track:${row.id}:label_created` });
      } else if (to === 'delivered') {
        this.notifications.notifyUser(row.user_id, 'order_delivered', { orderNumber: row.number });
      } else if (to === 'cancelled') {
        this.notifications.notifyUser(row.user_id, 'order_cancelled', { orderNumber: row.number });
      }
      if (actor === 'staff' && actorId) {
        this.audit.record(actorId, 'order.status_changed', 'order', row.id, { from: row.status, to, paymentEffect: effect });
      }
    });
  }
}
