import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { newId, nextSequenceValue, withTransaction } from '@commerce-hub/db';
import {
  assertReturnEligible,
  assertReturnTransition,
  computeRefund,
  DomainError,
  formatReturnNumber,
  type ReturnableOrder,
  type ReturnReason,
  type ReturnStatus,
} from '@commerce-hub/domain';
import type { CreateReturnRequest, Page, ReturnDto } from '@commerce-hub/contracts';
import type { AuditLog } from '../../adapters/audit-log.ts';
import type { PaymentGateway } from '../../adapters/payment-gateway.ts';
import type { Clock } from '../../platform/clock.ts';
import { offsetFor } from '../../platform/http.ts';
import { all, one, run } from '../../platform/sql.ts';
import type { InventoryService } from '../inventory/service.ts';
import type { NotificationService } from '../notifications/service.ts';
import type { OrderRow } from '../orders/repository.ts';
import type { OrderService } from '../orders/service.ts';

interface ReturnRow {
  id: string;
  number: string;
  order_id: string;
  order_number: string;
  user_id: string;
  status: ReturnStatus;
  reason: ReturnReason;
  customer_note: string | null;
  decision_note: string | null;
  refund_minor: number;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  customer_email?: string;
}

const RETURN_SELECT = `
  SELECT r.id, r.number, r.order_id, o.number AS order_number, r.user_id, r.status, r.reason, r.customer_note, r.decision_note,
         r.refund_minor, r.created_at, r.updated_at, u.full_name AS customer_name, u.email AS customer_email
    FROM returns r JOIN orders o ON o.id = r.order_id JOIN users u ON u.id = r.user_id`;

export interface ReturnsDeps {
  orders: OrderService;
  inventory: InventoryService;
  payments: PaymentGateway;
  notifications: NotificationService;
  audit: AuditLog;
  clock: Clock;
}

export class ReturnsService {
  private readonly db: DatabaseSync;
  private readonly d: ReturnsDeps;

  constructor(db: DatabaseSync, deps: ReturnsDeps) {
    this.db = db;
    this.d = deps;
  }

  /**
   * Builds the domain view of an order for return rules. `countStatuses`
   * selects which existing returns count as already returned.
   */
  private returnableOrder(order: OrderRow, countStatuses: readonly ReturnStatus[], excludeReturnId?: string): ReturnableOrder {
    const placeholders = countStatuses.map(() => '?').join(', ');
    const lines = all<{ id: string; quantity: number; line_total_minor: number; is_final_sale: number; already: number }>(
      this.db,
      `SELECT ol.id, ol.quantity, ol.line_total_minor, ol.is_final_sale,
              COALESCE((SELECT SUM(rl.quantity) FROM return_lines rl JOIN returns r ON r.id = rl.return_id
                         WHERE rl.order_line_id = ol.id AND r.status IN (${placeholders}) AND r.id != ?), 0) AS already
         FROM order_lines ol WHERE ol.order_id = ?`,
      ...(countStatuses as SQLInputValue[]),
      excludeReturnId ?? '',
      order.id,
    );
    return {
      status: order.status,
      deliveredAt: order.delivered_at,
      subtotalMinor: order.subtotal_minor,
      discountMinor: order.discount_minor,
      shippingMinor: order.shipping_minor,
      taxMinor: order.tax_minor,
      lines: lines.map((l) => ({
        orderLineId: l.id,
        quantity: l.quantity,
        lineTotalMinor: l.line_total_minor,
        isFinalSale: l.is_final_sale === 1,
        alreadyReturned: l.already,
      })),
    };
  }

  private toDto(row: ReturnRow, includeCustomer: boolean): ReturnDto {
    const lines = all<{ id: string; order_line_id: string; sku: string; product_name: string; quantity: number; restock: number }>(
      this.db,
      `SELECT rl.id, rl.order_line_id, ol.sku, ol.product_name, rl.quantity, rl.restock
         FROM return_lines rl JOIN order_lines ol ON ol.id = rl.order_line_id WHERE rl.return_id = ? ORDER BY rl.id`,
      row.id,
    );
    const order = this.d.orders.repo.byId(row.order_id) as OrderRow;
    const estimate = computeRefund(
      this.returnableOrder(order, ['received', 'refunded'], row.id),
      lines.map((l) => ({ orderLineId: l.order_line_id, quantity: l.quantity })),
      row.reason,
    );
    return {
      id: row.id,
      number: row.number,
      orderNumber: row.order_number,
      status: row.status,
      reason: row.reason,
      customerNote: row.customer_note,
      decisionNote: row.decision_note,
      refundMinor: row.refund_minor,
      estimatedRefundMinor: estimate.totalMinor,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lines: lines.map((l) => ({ id: l.id, orderLineId: l.order_line_id, sku: l.sku, productName: l.product_name, quantity: l.quantity, restock: l.restock === 1 })),
      ...(includeCustomer ? { customer: { id: row.user_id, fullName: row.customer_name ?? '', email: row.customer_email ?? '' } } : {}),
    };
  }

  private byNumber(number: string): ReturnRow {
    const row = one<ReturnRow>(this.db, `${RETURN_SELECT} WHERE r.number = ?`, number);
    if (!row) throw new DomainError('NOT_FOUND', 'return not found');
    return row;
  }

  /* ---------------------------------------------------------- customer */

  listForUser(userId: string): ReturnDto[] {
    return all<ReturnRow>(this.db, `${RETURN_SELECT} WHERE r.user_id = ? ORDER BY r.created_at DESC, r.id DESC`, userId).map((r) => this.toDto(r, false));
  }

  create(userId: string, request: CreateReturnRequest): ReturnDto {
    const number = withTransaction(this.db, () => {
      const order = this.d.orders.repo.byNumberForUser(request.orderNumber, userId);
      if (!order) throw new DomainError('NOT_FOUND', 'order not found');
      const view = this.returnableOrder(order, ['requested', 'approved', 'received', 'refunded']);
      assertReturnEligible(view, request.lines, this.d.clock.now());

      const now = this.d.clock.now().toISOString();
      const id = newId('ret');
      const returnNumber = formatReturnNumber(nextSequenceValue(this.db, 'return_sequence'));
      run(
        this.db,
        `INSERT INTO returns (id, number, order_id, user_id, status, reason, customer_note, refund_minor, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'requested', ?, ?, 0, ?, ?)`,
        id,
        returnNumber,
        order.id,
        userId,
        request.reason,
        request.note ?? null,
        now,
        now,
      );
      for (const line of request.lines) {
        run(this.db, 'INSERT INTO return_lines (id, return_id, order_line_id, quantity, restock) VALUES (?, ?, ?, ?, 1)', newId('rln'), id, line.orderLineId, line.quantity);
      }
      this.d.orders.repo.recordEvent(order.id, 'return_requested', null, null, `Return ${returnNumber} requested`, userId, now);
      return returnNumber;
    });
    return this.toDto(this.byNumber(number), false);
  }

  cancelByCustomer(userId: string, number: string): ReturnDto {
    const row = this.byNumber(number);
    if (row.user_id !== userId) throw new DomainError('NOT_FOUND', 'return not found');
    assertReturnTransition(row.status, 'cancelled');
    run(this.db, "UPDATE returns SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = ?", this.d.clock.now().toISOString(), row.id, row.status);
    return this.toDto(this.byNumber(number), false);
  }

  /* ------------------------------------------------------------- staff */

  adminList(query: { status?: ReturnStatus | undefined; page: number; pageSize: number }): Page<ReturnDto> {
    const filter = query.status ? 'WHERE r.status = ?' : '';
    const params: SQLInputValue[] = query.status ? [query.status] : [];
    const rows = all<ReturnRow>(
      this.db,
      `${RETURN_SELECT} ${filter} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
      ...params,
      query.pageSize,
      offsetFor(query.page, query.pageSize),
    );
    const total = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM returns r ${filter}`, ...params)?.n ?? 0;
    return { items: rows.map((r) => this.toDto(r, true)), page: query.page, pageSize: query.pageSize, total };
  }

  adminGet(number: string): ReturnDto {
    return this.toDto(this.byNumber(number), true);
  }

  decide(actorId: string, number: string, decision: 'approve' | 'reject', note: string | null): ReturnDto {
    const row = this.byNumber(number);
    const to: ReturnStatus = decision === 'approve' ? 'approved' : 'rejected';
    assertReturnTransition(row.status, to);
    if (to === 'rejected' && !note) throw new DomainError('VALIDATION', 'a note is required when rejecting a return');
    withTransaction(this.db, () => {
      const now = this.d.clock.now().toISOString();
      const changed = run(
        this.db,
        'UPDATE returns SET status = ?, decision_note = ?, decided_by = ?, updated_at = ? WHERE id = ? AND status = ?',
        to,
        note,
        actorId,
        now,
        row.id,
        row.status,
      );
      if (changed !== 1) throw new DomainError('CONFLICT', 'the return was updated by someone else');
      if (to === 'approved') this.d.notifications.notifyUser(row.user_id, 'return_approved', { returnNumber: row.number });
      else this.d.notifications.notifyUser(row.user_id, 'return_rejected', { returnNumber: row.number, reason: note });
      this.d.audit.record(actorId, `return.${to}`, 'return', row.id, {});
    });
    return this.adminGet(number);
  }

  /**
   * Records receipt of returned goods, restocks the lines flagged as
   * resellable and refunds the customer through the payment provider.
   */
  async receive(actorId: string, number: string, lines: readonly { returnLineId: string; restock: boolean }[]): Promise<ReturnDto> {
    const row = this.byNumber(number);
    assertReturnTransition(row.status, 'received');
    const order = this.d.orders.repo.byId(row.order_id) as OrderRow;
    const returnLines = all<{ id: string; order_line_id: string; quantity: number; variant_id: string; warehouse_id: string }>(
      this.db,
      `SELECT rl.id, rl.order_line_id, rl.quantity, ol.variant_id, ol.warehouse_id
         FROM return_lines rl JOIN order_lines ol ON ol.id = rl.order_line_id WHERE rl.return_id = ?`,
      row.id,
    );
    const flags = new Map(lines.map((l) => [l.returnLineId, l.restock]));
    const unknown = lines.filter((l) => !returnLines.some((rl) => rl.id === l.returnLineId));
    if (unknown.length > 0) throw new DomainError('VALIDATION', 'line does not belong to this return');

    const refund = computeRefund(
      this.returnableOrder(order, ['received', 'refunded'], row.id),
      returnLines.map((l) => ({ orderLineId: l.order_line_id, quantity: l.quantity })),
      row.reason,
    );
    const refundable = Math.min(refund.totalMinor, order.total_minor - order.refunded_minor);
    const providerRef = this.d.orders.repo.authorizationRef(order.id);
    if (!providerRef) throw new DomainError('CONFLICT', 'order has no payment on record to refund');

    const now = this.d.clock.now().toISOString();
    withTransaction(this.db, () => {
      const changed = run(this.db, "UPDATE returns SET status = 'received', updated_at = ? WHERE id = ? AND status = 'approved'", now, row.id);
      if (changed !== 1) throw new DomainError('CONFLICT', 'the return was updated by someone else');
      for (const l of returnLines) run(this.db, 'UPDATE return_lines SET restock = ? WHERE id = ?', flags.get(l.id) === false ? 0 : 1, l.id);
      const restock = returnLines.filter((l) => flags.get(l.id) !== false);
      this.d.inventory.restock(restock.map((l) => ({ variantId: l.variant_id, warehouseId: l.warehouse_id, quantity: l.quantity })), row.id, actorId);
      this.d.audit.record(actorId, 'return.received', 'return', row.id, { restocked: restock.length });
    });

    const result = refundable > 0 ? await this.d.payments.refund(providerRef, refundable) : { status: 'succeeded' as const, refundRef: providerRef };
    if (result.status !== 'succeeded') throw new DomainError('PAYMENT_DECLINED', 'refund failed; the return remains received for follow-up');

    withTransaction(this.db, () => {
      const at = this.d.clock.now().toISOString();
      run(this.db, "UPDATE returns SET status = 'refunded', refund_minor = ?, updated_at = ? WHERE id = ? AND status = 'received'", refundable, at, row.id);
      if (refundable > 0) {
        this.d.orders.repo.recordPayment(order.id, result.refundRef, 'refund', 'succeeded', refundable, at);
        this.d.orders.repo.addRefund(order.id, refundable, at);
      }
      this.d.orders.repo.recordEvent(order.id, 'refund_issued', null, null, `Refund for ${row.number}`, actorId, at);
      this.d.notifications.notifyUser(row.user_id, 'refund_issued', { returnNumber: row.number, amount: refundable });
    });
    return this.adminGet(number);
  }
}
