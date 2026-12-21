import { newId } from '@commerce-hub/db';
import { summarizeSales } from '@commerce-hub/domain';

/**
 * Stores a snapshot of one UTC day's sales so the dashboard can show
 * history without re-aggregating orders.
 *
 * @param {import('../worker.js').HandlerContext} ctx
 * @param {{ date?: unknown }} payload  date as YYYY-MM-DD
 */
export function snapshotDailySales(ctx, payload) {
  const date = String(payload.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('daily sales snapshot needs a YYYY-MM-DD date');
  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const facts = /** @type {{ placed_at: string, total_minor: number, discount_minor: number, refunded_minor: number }[]} */ (
    ctx.db
      .prepare(
        `SELECT placed_at, total_minor, discount_minor, refunded_minor FROM orders
          WHERE status IN ('paid', 'picking', 'shipped', 'delivered') AND placed_at >= ? AND placed_at < ?`,
      )
      .all(start.toISOString(), end.toISOString())
  ).map((r) => ({ placedAt: r.placed_at, totalMinor: r.total_minor, discountMinor: r.discount_minor, refundedMinor: r.refunded_minor }));
  const [row] = summarizeSales(facts, 'day');
  const data = row ?? { bucket: date, orders: 0, grossMinor: 0, discountMinor: 0, refundMinor: 0, netMinor: 0, averageOrderMinor: 0 };
  ctx.db
    .prepare(
      `INSERT INTO report_snapshots (id, kind, period_start, period_end, data_json, created_at) VALUES (?, 'daily_sales', ?, ?, ?, ?)
       ON CONFLICT (kind, period_start, period_end) DO UPDATE SET data_json = excluded.data_json, created_at = excluded.created_at`,
    )
    .run(newId('rpt'), start.toISOString(), end.toISOString(), JSON.stringify(data), ctx.now().toISOString());
  return { outcome: 'stored', orders: data.orders };
}
