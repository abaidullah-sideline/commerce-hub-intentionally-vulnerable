import { withTransaction } from '@commerce-hub/db';
import { assertOrderTransition, simulatedReviewDecision } from '@commerce-hub/domain';
import { notifyUser, recordOrderEvent } from '../notify.js';

/**
 * Settles an authorisation the simulated provider held for review, in case
 * no webhook arrived. Mirrors the API's resolvePendingPayment and is
 * idempotent: an order that has already moved on is left untouched.
 *
 * @param {import('../worker.js').HandlerContext} ctx
 * @param {{ orderId?: unknown }} payload
 */
export function reconcilePayment(ctx, payload) {
  const orderId = String(payload.orderId ?? '');
  return withTransaction(ctx.db, () => {
    const order = /** @type {{ id: string, number: string, user_id: string, status: string, total_minor: number } | undefined} */ (
      ctx.db.prepare('SELECT id, number, user_id, status, total_minor FROM orders WHERE id = ?').get(orderId)
    );
    if (!order || order.status !== 'pending_payment') return { outcome: 'skipped' };
    const payment = /** @type {{ provider_ref: string } | undefined} */ (
      ctx.db.prepare("SELECT provider_ref FROM payments WHERE order_id = ? AND kind = 'authorization' AND status = 'pending'").get(order.id)
    );
    if (!payment) return { outcome: 'skipped' };

    const decision = simulatedReviewDecision(payment.provider_ref);
    const now = ctx.now();
    const at = now.toISOString();
    ctx.db.prepare("UPDATE payments SET status = ? WHERE provider_ref = ? AND kind = 'authorization' AND status = 'pending'").run(decision === 'succeeded' ? 'succeeded' : 'failed', payment.provider_ref);

    if (decision === 'succeeded') {
      assertOrderTransition('pending_payment', 'paid', 'system');
      ctx.db.prepare("UPDATE orders SET status = 'paid', payment_status = 'authorized', updated_at = ? WHERE id = ? AND status = 'pending_payment'").run(at, order.id);
      recordOrderEvent(ctx.db, order.id, 'status_changed', 'pending_payment', 'paid', 'Payment approved after review', now);
      notifyUser(ctx.db, order.user_id, 'order_confirmed', { orderNumber: order.number, total: order.total_minor }, now);
    } else {
      assertOrderTransition('pending_payment', 'cancelled', 'system');
      ctx.db.prepare("UPDATE orders SET status = 'cancelled', payment_status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending_payment'").run(at, order.id);
      const lines = /** @type {{ variant_id: string, warehouse_id: string, quantity: number }[]} */ (
        ctx.db.prepare('SELECT variant_id, warehouse_id, quantity FROM order_lines WHERE order_id = ?').all(order.id)
      );
      const release = ctx.db.prepare('UPDATE stock_levels SET reserved = MAX(0, reserved - ?) WHERE variant_id = ? AND warehouse_id = ?');
      for (const l of lines) release.run(l.quantity, l.variant_id, l.warehouse_id);
      recordOrderEvent(ctx.db, order.id, 'status_changed', 'pending_payment', 'cancelled', 'Payment declined after review', now);
      notifyUser(ctx.db, order.user_id, 'order_cancelled', { orderNumber: order.number }, now);
    }
    return { outcome: decision };
  });
}
