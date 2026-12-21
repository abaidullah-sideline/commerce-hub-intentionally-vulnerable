import { withTransaction } from '@commerce-hub/db';
import { assertOrderTransition, nextTrackingEvent, TRACKING_EVENT_TYPES } from '@commerce-hub/domain';
import { notifyUser, recordOrderEvent } from '../notify.js';
import { enqueue } from '../queue.js';

const LABELS = {
  label_created: 'Shipping label created',
  picked_up: 'Picked up by carrier',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
};

/**
 * Simulates carrier scans for a shipped order: each run records the next
 * tracking event and schedules the following one; the final scan marks the
 * order delivered.
 *
 * @param {import('../worker.js').HandlerContext} ctx
 * @param {{ orderId?: unknown }} payload
 */
export function trackShipment(ctx, payload) {
  const orderId = String(payload.orderId ?? '');
  return withTransaction(ctx.db, () => {
    const order = /** @type {{ id: string, number: string, user_id: string, status: string } | undefined} */ (
      ctx.db.prepare('SELECT id, number, user_id, status FROM orders WHERE id = ?').get(orderId)
    );
    if (!order || order.status !== 'shipped') return { outcome: 'skipped' };
    const last = /** @type {{ note: string } | undefined} */ (
      ctx.db.prepare("SELECT note FROM order_events WHERE order_id = ? AND type = 'tracking' ORDER BY created_at DESC, id DESC LIMIT 1").get(order.id)
    );
    const lastType = /** @type {import('@commerce-hub/domain').TrackingEventType | null} */ (
      TRACKING_EVENT_TYPES.find((t) => LABELS[t] === last?.note) ?? null
    );
    const next = nextTrackingEvent(lastType);
    if (!next) return { outcome: 'complete' };

    const now = ctx.now();
    recordOrderEvent(ctx.db, order.id, 'tracking', null, null, LABELS[next], now);
    if (next === 'delivered') {
      assertOrderTransition('shipped', 'delivered', 'system');
      ctx.db.prepare("UPDATE orders SET status = 'delivered', delivered_at = ?, updated_at = ? WHERE id = ? AND status = 'shipped'").run(now.toISOString(), now.toISOString(), order.id);
      recordOrderEvent(ctx.db, order.id, 'status_changed', 'shipped', 'delivered', 'Delivered (simulated carrier)', now);
      notifyUser(ctx.db, order.user_id, 'order_delivered', { orderNumber: order.number }, now);
      return { outcome: 'delivered' };
    }
    enqueue(ctx.db, 'shipment.track', { orderId: order.id }, {
      runAt: new Date(now.getTime() + ctx.settings.trackingStepMs),
      dedupeKey: `track:${order.id}:${next}`,
    });
    return { outcome: next };
  });
}
