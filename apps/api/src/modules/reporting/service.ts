import type { DatabaseSync } from 'node:sqlite';
import { parseReportRange, summarizeSales, toCsv, type OrderFact, type ReportGranularity } from '@commerce-hub/domain';
import type { DashboardDto, SalesReportDto, TopProductRowDto, ValuationRowDto } from '@commerce-hub/contracts';
import type { Clock } from '../../platform/clock.ts';
import { all, one } from '../../platform/sql.ts';
import type { OrderService } from '../orders/service.ts';

/** Revenue figures exclude cancelled orders; refunds are reported separately. */
const COUNTED_STATUSES = "('paid', 'picking', 'shipped', 'delivered')";

export class ReportingService {
  private readonly db: DatabaseSync;
  private readonly orders: OrderService;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, orders: OrderService, clock: Clock) {
    this.db = db;
    this.orders = orders;
    this.clock = clock;
  }

  sales(from: string, to: string, granularity: ReportGranularity): SalesReportDto {
    const range = parseReportRange(from, to);
    const facts = all<{ placed_at: string; total_minor: number; discount_minor: number; refunded_minor: number }>(
      this.db,
      `SELECT placed_at, total_minor, discount_minor, refunded_minor FROM orders
        WHERE status IN ${COUNTED_STATUSES} AND placed_at >= ? AND placed_at < ?`,
      range.from.toISOString(),
      range.to.toISOString(),
    ).map<OrderFact>((r) => ({ placedAt: r.placed_at, totalMinor: r.total_minor, discountMinor: r.discount_minor, refundedMinor: r.refunded_minor }));
    const rows = summarizeSales(facts, granularity);
    const orders = rows.reduce((n, r) => n + r.orders, 0);
    const gross = rows.reduce((n, r) => n + r.grossMinor, 0);
    const refunds = rows.reduce((n, r) => n + r.refundMinor, 0);
    return {
      granularity,
      from,
      to,
      rows,
      totals: {
        orders,
        grossMinor: gross,
        discountMinor: rows.reduce((n, r) => n + r.discountMinor, 0),
        refundMinor: refunds,
        netMinor: gross - refunds,
        averageOrderMinor: orders ? Math.round(gross / orders) : 0,
      },
    };
  }

  salesCsv(report: SalesReportDto): string {
    return toCsv(
      ['period', 'orders', 'gross', 'discounts', 'refunds', 'net', 'average_order'],
      report.rows.map((r) => [r.bucket, r.orders, cents(r.grossMinor), cents(r.discountMinor), cents(r.refundMinor), cents(r.netMinor), cents(r.averageOrderMinor)]),
    );
  }

  topProducts(from: string, to: string, by: 'units' | 'revenue', limit: number): TopProductRowDto[] {
    const range = parseReportRange(from, to);
    const order = by === 'units' ? 'units DESC, revenue DESC' : 'revenue DESC, units DESC';
    return all<{ sku: string; product_name: string; variant_title: string; units: number; revenue: number }>(
      this.db,
      `SELECT ol.sku, ol.product_name, ol.variant_title, SUM(ol.quantity) AS units, SUM(ol.line_total_minor) AS revenue
         FROM order_lines ol JOIN orders o ON o.id = ol.order_id
        WHERE o.status IN ${COUNTED_STATUSES} AND o.placed_at >= ? AND o.placed_at < ?
        GROUP BY ol.sku, ol.product_name, ol.variant_title
        ORDER BY ${order}, ol.sku
        LIMIT ?`,
      range.from.toISOString(),
      range.to.toISOString(),
      limit,
    ).map((r) => ({ sku: r.sku, productName: r.product_name, variantTitle: r.variant_title, units: r.units, revenueMinor: r.revenue }));
  }

  topProductsCsv(rows: TopProductRowDto[]): string {
    return toCsv(['sku', 'product', 'variant', 'units', 'revenue'], rows.map((r) => [r.sku, r.productName, r.variantTitle, r.units, cents(r.revenueMinor)]));
  }

  /** Retail value of on-hand stock grouped by top-level category. */
  valuation(): { items: ValuationRowDto[]; totalMinor: number } {
    const items = all<{ category: string; units: number; value: number }>(
      this.db,
      `SELECT COALESCE(parent.name, c.name) AS category, SUM(sl.on_hand) AS units, SUM(sl.on_hand * v.price_minor) AS value
         FROM stock_levels sl
         JOIN variants v ON v.id = sl.variant_id
         JOIN products p ON p.id = v.product_id
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN categories parent ON parent.id = c.parent_id
        GROUP BY COALESCE(parent.name, c.name)
        ORDER BY value DESC`,
    ).map((r) => ({ category: r.category, units: r.units, retailValueMinor: r.value }));
    return { items, totalMinor: items.reduce((n, r) => n + r.retailValueMinor, 0) };
  }

  valuationCsv(items: ValuationRowDto[]): string {
    return toCsv(['category', 'units', 'retail_value'], items.map((r) => [r.category, r.units, cents(r.retailValueMinor)]));
  }

  dashboard(): DashboardDto {
    const now = this.clock.now();
    const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const count = (sql: string, ...params: string[]) => one<{ n: number }>(this.db, sql, ...params)?.n ?? 0;
    return {
      ordersToday: count(`SELECT COUNT(*) AS n FROM orders WHERE placed_at >= ? AND status IN ${COUNTED_STATUSES}`, startOfDay),
      revenueTodayMinor: count(`SELECT COALESCE(SUM(total_minor), 0) AS n FROM orders WHERE placed_at >= ? AND status IN ${COUNTED_STATUSES}`, startOfDay),
      openOrders: count("SELECT COUNT(*) AS n FROM orders WHERE status IN ('pending_payment', 'paid', 'picking')"),
      awaitingPicking: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'paid'"),
      pendingReturns: count("SELECT COUNT(*) AS n FROM returns WHERE status IN ('requested', 'approved')"),
      lowStockSkus: count('SELECT COUNT(DISTINCT variant_id) AS n FROM stock_levels WHERE on_hand - reserved <= reorder_point'),
      revenueLast30Minor: count(`SELECT COALESCE(SUM(total_minor - refunded_minor), 0) AS n FROM orders WHERE placed_at >= ? AND status IN ${COUNTED_STATUSES}`, thirtyDaysAgo),
      recentOrders: this.orders.adminList({ page: 1, pageSize: 8 }).items,
    };
  }
}

/** Formats minor units as a plain decimal for CSV (e.g. 1234 -> "12.34"). */
function cents(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
