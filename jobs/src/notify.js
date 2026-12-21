import { newId } from '@commerce-hub/db';
import { renderNotification } from '@commerce-hub/domain';
import { enqueue } from './queue.js';

/**
 * Worker-side equivalent of the API's NotificationService.notifyUser: writes
 * in-app and pending email notifications and queues email dispatch.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} userId
 * @param {import('@commerce-hub/domain').NotificationTemplate} template
 * @param {Record<string, unknown>} payload
 * @param {Date} now
 */
export function notifyUser(db, userId, template, payload, now) {
  const rendered = renderNotification(template, payload);
  const at = now.toISOString();
  for (const channel of rendered.channels) {
    const id = newId('ntf');
    db.prepare(
      `INSERT INTO notifications (id, user_id, audience, channel, template, subject, body, status, created_at, sent_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, channel, template, rendered.subject, rendered.body, channel === 'in_app' ? 'sent' : 'pending', at, channel === 'in_app' ? at : null);
    if (channel === 'email') enqueue(db, 'notification.dispatch', { notificationId: id }, { runAt: now });
  }
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {import('@commerce-hub/domain').NotificationTemplate} template
 * @param {Record<string, unknown>} payload
 * @param {Date} now
 */
export function notifyStaff(db, template, payload, now) {
  const rendered = renderNotification(template, payload);
  db.prepare(
    `INSERT INTO notifications (id, user_id, audience, channel, template, subject, body, status, created_at, sent_at)
     VALUES (?, NULL, 'staff', 'in_app', ?, ?, ?, 'sent', ?, ?)`,
  ).run(newId('ntf'), template, rendered.subject, rendered.body, now.toISOString(), now.toISOString());
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} orderId
 * @param {string} type
 * @param {string | null} from
 * @param {string | null} to
 * @param {string | null} note
 * @param {Date} now
 */
export function recordOrderEvent(db, orderId, type, from, to, note, now) {
  db.prepare(
    `INSERT INTO order_events (id, order_id, type, from_status, to_status, note, actor_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(newId('oev'), orderId, type, from, to, note, now.toISOString());
}
