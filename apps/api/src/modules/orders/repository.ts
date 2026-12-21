import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { newId } from '@commerce-hub/db';
import type { OrderStatus, PaymentStatus, ShippingMethod, ShipTo } from '@commerce-hub/domain';
import { all, likePattern, one, run } from '../../platform/sql.ts';

export interface OrderRow {
  id: string;
  number: string;
  user_id: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  subtotal_minor: number;
  discount_minor: number;
  shipping_minor: number;
  tax_minor: number;
  total_minor: number;
  refunded_minor: number;
  shipping_method: ShippingMethod;
  ship_to_json: string;
  promotion_codes: string | null;
  placed_at: string;
  updated_at: string;
  delivered_at: string | null;
}

export interface OrderLineRow {
  id: string;
  order_id: string;
  variant_id: string;
  warehouse_id: string;
  sku: string;
  product_name: string;
  variant_title: string;
  is_final_sale: number;
  quantity: number;
  unit_price_minor: number;
  discount_minor: number;
  line_total_minor: number;
  /** Units on returns that are not rejected or cancelled. */
  returned_quantity: number;
}

export interface NewOrder {
  id: string;
  number: string;
  userId: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  shippingMethod: ShippingMethod;
  shipTo: ShipTo;
  promotionCodes: string[];
  placedAt: string;
}

export interface NewOrderLine {
  variantId: string;
  warehouseId: string;
  sku: string;
  productName: string;
  variantTitle: string;
  isFinalSale: boolean;
  quantity: number;
  unitPriceMinor: number;
  discountMinor: number;
  lineTotalMinor: number;
}

export interface AdminOrderFilters {
  status?: OrderStatus | undefined;
  q?: string | undefined;
  limit: number;
  offset: number;
}

export class OrderRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  byNumber(number: string): OrderRow | undefined {
    return one<OrderRow>(this.db, 'SELECT * FROM orders WHERE number = ?', number);
  }

  /** Lookup scoped to the owner: another customer's order is indistinguishable from a missing one. */
  byNumberForUser(number: string, userId: string): OrderRow | undefined {
    return one<OrderRow>(this.db, 'SELECT * FROM orders WHERE number = ? AND user_id = ?', number, userId);
  }

  byId(id: string): OrderRow | undefined {
    return one<OrderRow>(this.db, 'SELECT * FROM orders WHERE id = ?', id);
  }

  lines(orderId: string): OrderLineRow[] {
    return all<OrderLineRow>(
      this.db,
      `SELECT ol.*,
              COALESCE((SELECT SUM(rl.quantity) FROM return_lines rl JOIN returns r ON r.id = rl.return_id
                         WHERE rl.order_line_id = ol.id AND r.status NOT IN ('rejected', 'cancelled')), 0) AS returned_quantity
         FROM order_lines ol WHERE ol.order_id = ? ORDER BY ol.id`,
      orderId,
    );
  }

  events(orderId: string) {
    return all<{ type: string; from_status: string | null; to_status: string | null; note: string | null; created_at: string }>(
      this.db,
      'SELECT type, from_status, to_status, note, created_at FROM order_events WHERE order_id = ? ORDER BY created_at, id',
      orderId,
    );
  }

  payments(orderId: string) {
    return all<{ kind: string; status: string; amount_minor: number; provider_ref: string; created_at: string }>(
      this.db,
      'SELECT kind, status, amount_minor, provider_ref, created_at FROM payments WHERE order_id = ? ORDER BY created_at, id',
      orderId,
    );
  }

  authorizationRef(orderId: string): string | undefined {
    return one<{ provider_ref: string }>(
      this.db,
      "SELECT provider_ref FROM payments WHERE order_id = ? AND kind = 'authorization' ORDER BY created_at DESC LIMIT 1",
      orderId,
    )?.provider_ref;
  }

  listForUser(userId: string, limit: number, offset: number) {
    const rows = all<OrderRow & { item_count: number }>(
      this.db,
      `SELECT o.*, (SELECT SUM(quantity) FROM order_lines WHERE order_id = o.id) AS item_count
         FROM orders o WHERE o.user_id = ? ORDER BY o.placed_at DESC, o.id DESC LIMIT ? OFFSET ?`,
      userId,
      limit,
      offset,
    );
    const total = one<{ n: number }>(this.db, 'SELECT COUNT(*) AS n FROM orders WHERE user_id = ?', userId)?.n ?? 0;
    return { rows, total };
  }

  adminList(filters: AdminOrderFilters) {
    const where: string[] = ['1 = 1'];
    const params: SQLInputValue[] = [];
    if (filters.status) {
      where.push('o.status = ?');
      params.push(filters.status);
    }
    if (filters.q) {
      const pattern = likePattern(filters.q);
      where.push("(o.number LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.full_name LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern, pattern);
    }
    const filter = where.join(' AND ');
    const rows = all<OrderRow & { item_count: number; customer_name: string; customer_email: string }>(
      this.db,
      `SELECT o.*, u.full_name AS customer_name, u.email AS customer_email,
              (SELECT SUM(quantity) FROM order_lines WHERE order_id = o.id) AS item_count
         FROM orders o JOIN users u ON u.id = o.user_id
        WHERE ${filter}
        ORDER BY o.placed_at DESC, o.id DESC LIMIT ? OFFSET ?`,
      ...params,
      filters.limit,
      filters.offset,
    );
    const total = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM orders o JOIN users u ON u.id = o.user_id WHERE ${filter}`, ...params)?.n ?? 0;
    return { rows, total };
  }

  insert(order: NewOrder, lines: readonly NewOrderLine[]): void {
    run(
      this.db,
      `INSERT INTO orders (id, number, user_id, status, payment_status, currency, subtotal_minor, discount_minor, shipping_minor, tax_minor,
                           total_minor, refunded_minor, shipping_method, ship_to_json, promotion_codes, placed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      order.id,
      order.number,
      order.userId,
      order.status,
      order.paymentStatus,
      order.subtotalMinor,
      order.discountMinor,
      order.shippingMinor,
      order.taxMinor,
      order.totalMinor,
      order.shippingMethod,
      JSON.stringify(order.shipTo),
      order.promotionCodes.length ? order.promotionCodes.join(',') : null,
      order.placedAt,
      order.placedAt,
    );
    for (const l of lines) {
      run(
        this.db,
        `INSERT INTO order_lines (id, order_id, variant_id, warehouse_id, sku, product_name, variant_title, is_final_sale, quantity,
                                  unit_price_minor, discount_minor, line_total_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId('oln'),
        order.id,
        l.variantId,
        l.warehouseId,
        l.sku,
        l.productName,
        l.variantTitle,
        l.isFinalSale ? 1 : 0,
        l.quantity,
        l.unitPriceMinor,
        l.discountMinor,
        l.lineTotalMinor,
      );
    }
  }

  /** Optimistic status change: succeeds only if the order is still in `from`. */
  updateStatus(orderId: string, from: OrderStatus, to: OrderStatus, paymentStatus: PaymentStatus, at: string, deliveredAt: string | null): boolean {
    return (
      run(
        this.db,
        `UPDATE orders SET status = ?, payment_status = ?, updated_at = ?, delivered_at = COALESCE(?, delivered_at)
          WHERE id = ? AND status = ?`,
        to,
        paymentStatus,
        at,
        deliveredAt,
        orderId,
        from,
      ) === 1
    );
  }

  addRefund(orderId: string, amountMinor: number, at: string): void {
    run(
      this.db,
      `UPDATE orders SET refunded_minor = refunded_minor + ?,
              payment_status = CASE WHEN refunded_minor + ? >= total_minor THEN 'refunded' ELSE 'partially_refunded' END,
              updated_at = ?
        WHERE id = ?`,
      amountMinor,
      amountMinor,
      at,
      orderId,
    );
  }

  recordEvent(orderId: string, type: string, from: string | null, to: string | null, note: string | null, actorId: string | null, at: string): void {
    run(
      this.db,
      `INSERT INTO order_events (id, order_id, type, from_status, to_status, note, actor_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId('oev'),
      orderId,
      type,
      from,
      to,
      note,
      actorId,
      at,
    );
  }

  recordPayment(orderId: string, providerRef: string, kind: 'authorization' | 'capture' | 'void' | 'refund', status: 'pending' | 'succeeded' | 'failed', amountMinor: number, at: string): void {
    run(
      this.db,
      'INSERT INTO payments (id, order_id, provider_ref, kind, status, amount_minor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      newId('pay'),
      orderId,
      providerRef,
      kind,
      status,
      amountMinor,
      at,
    );
  }
}
