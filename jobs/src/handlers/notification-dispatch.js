import { newId, withTransaction } from '@commerce-hub/db';

/**
 * Delivers a pending email notification to the simulated mail sink
 * (`email_log`). No message ever leaves the machine.
 *
 * @param {import('../worker.js').HandlerContext} ctx
 * @param {{ notificationId?: unknown }} payload
 */
export function dispatchNotification(ctx, payload) {
  const notificationId = String(payload.notificationId ?? '');
  const row = /** @type {{ id: string, subject: string, body: string, status: string, email: string | null } | undefined} */ (
    ctx.db
      .prepare(
        `SELECT n.id, n.subject, n.body, n.status, u.email FROM notifications n LEFT JOIN users u ON u.id = n.user_id
          WHERE n.id = ? AND n.channel = 'email'`,
      )
      .get(notificationId)
  );
  if (!row || row.status !== 'pending') return { outcome: 'skipped' };
  if (!row.email) {
    ctx.db.prepare("UPDATE notifications SET status = 'failed' WHERE id = ?").run(row.id);
    return { outcome: 'failed', reason: 'recipient missing' };
  }
  const at = ctx.now().toISOString();
  withTransaction(ctx.db, () => {
    ctx.db.prepare('INSERT INTO email_log (id, notification_id, to_address, subject, body, delivered_at) VALUES (?, ?, ?, ?, ?, ?)').run(newId('eml'), row.id, row.email, row.subject, row.body, at);
    ctx.db.prepare("UPDATE notifications SET status = 'sent', sent_at = ?, attempts = attempts + 1 WHERE id = ?").run(at, row.id);
  });
  return { outcome: 'sent' };
}
