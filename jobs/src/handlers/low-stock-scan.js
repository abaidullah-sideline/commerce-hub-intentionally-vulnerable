import { notifyStaff } from '../notify.js';

/**
 * Raises a staff alert for each stock row at or below its reorder point,
 * at most once per SKU and warehouse per day.
 *
 * @param {import('../worker.js').HandlerContext} ctx
 */
export function scanLowStock(ctx) {
  const now = ctx.now();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const rows = /** @type {{ sku: string, code: string, available: number, reorder_point: number }[]} */ (
    ctx.db
      .prepare(
        `SELECT v.sku, w.code, sl.on_hand - sl.reserved AS available, sl.reorder_point
           FROM stock_levels sl
           JOIN variants v ON v.id = sl.variant_id AND v.status = 'active'
           JOIN products p ON p.id = v.product_id AND p.status = 'active'
           JOIN warehouses w ON w.id = sl.warehouse_id
          WHERE sl.on_hand - sl.reserved <= sl.reorder_point
          ORDER BY available, v.sku`,
      )
      .all()
  );
  const recent = ctx.db.prepare("SELECT 1 AS x FROM notifications WHERE template = 'low_stock_alert' AND audience = 'staff' AND subject = ? AND body LIKE ? AND created_at >= ?");
  let raised = 0;
  for (const r of rows) {
    const subject = `Low stock: ${r.sku}`;
    if (recent.get(subject, `% in ${r.code} %`, since)) continue;
    notifyStaff(ctx.db, 'low_stock_alert', { sku: r.sku, available: r.available, warehouse: r.code, reorderPoint: r.reorder_point }, now);
    raised += 1;
  }
  return { outcome: 'scanned', lowRows: rows.length, raised };
}
