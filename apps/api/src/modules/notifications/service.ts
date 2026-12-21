import type { DatabaseSync } from 'node:sqlite';
import { newId } from '@commerce-hub/db';
import { DomainError, renderNotification, type NotificationTemplate } from '@commerce-hub/domain';
import type { NotificationDto, OutboxEntryDto, Page } from '@commerce-hub/contracts';
import type { JobQueue } from '../../adapters/job-queue.ts';
import type { Clock } from '../../platform/clock.ts';
import { offsetFor } from '../../platform/http.ts';
import { all, one, run } from '../../platform/sql.ts';

interface NotificationRow {
  id: string;
  template: string;
  subject: string;
  body: string;
  status: string;
  created_at: string;
  read_at: string | null;
}

const toDto = (r: NotificationRow): NotificationDto => ({
  id: r.id,
  template: r.template,
  subject: r.subject,
  body: r.body,
  status: r.status,
  createdAt: r.created_at,
  readAt: r.read_at,
});

/**
 * Creates notifications for customers and staff. In-app messages are
 * immediately visible; email copies are written as `pending` and delivered
 * by the worker's dispatch job into the simulated email log.
 */
export class NotificationService {
  private readonly db: DatabaseSync;
  private readonly jobs: JobQueue;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, jobs: JobQueue, clock: Clock) {
    this.db = db;
    this.jobs = jobs;
    this.clock = clock;
  }

  notifyUser(userId: string, template: NotificationTemplate, payload: Record<string, unknown>): void {
    const rendered = renderNotification(template, payload);
    const now = this.clock.now().toISOString();
    for (const channel of rendered.channels) {
      const id = newId('ntf');
      run(
        this.db,
        `INSERT INTO notifications (id, user_id, audience, channel, template, subject, body, status, created_at, sent_at)
         VALUES (?, ?, 'user', ?, ?, ?, ?, ?, ?, ?)`,
        id,
        userId,
        channel,
        template,
        rendered.subject,
        rendered.body,
        channel === 'in_app' ? 'sent' : 'pending',
        now,
        channel === 'in_app' ? now : null,
      );
      if (channel === 'email') this.jobs.enqueue('notification.dispatch', { notificationId: id });
    }
  }

  notifyStaff(template: NotificationTemplate, payload: Record<string, unknown>): void {
    const rendered = renderNotification(template, payload);
    const now = this.clock.now().toISOString();
    run(
      this.db,
      `INSERT INTO notifications (id, user_id, audience, channel, template, subject, body, status, created_at, sent_at)
       VALUES (?, NULL, 'staff', 'in_app', ?, ?, ?, 'sent', ?, ?)`,
      newId('ntf'),
      template,
      rendered.subject,
      rendered.body,
      now,
      now,
    );
  }

  listForUser(userId: string, page: number, pageSize: number, unreadOnly = false): Page<NotificationDto> & { unread: number } {
    const filter = unreadOnly ? 'AND read_at IS NULL' : '';
    const rows = all<NotificationRow>(
      this.db,
      `SELECT id, template, subject, body, status, created_at, read_at FROM notifications
        WHERE user_id = ? AND channel = 'in_app' ${filter}
        ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      userId,
      pageSize,
      offsetFor(page, pageSize),
    );
    const total = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND channel = 'in_app' ${filter}`, userId);
    const unread = one<{ n: number }>(
      this.db,
      "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND channel = 'in_app' AND read_at IS NULL",
      userId,
    );
    return { items: rows.map(toDto), page, pageSize, total: total?.n ?? 0, unread: unread?.n ?? 0 };
  }

  listForStaff(limit = 20): NotificationDto[] {
    return all<NotificationRow>(
      this.db,
      `SELECT id, template, subject, body, status, created_at, read_at FROM notifications
        WHERE audience = 'staff' ORDER BY created_at DESC, id DESC LIMIT ?`,
      limit,
    ).map(toDto);
  }

  markRead(userId: string, notificationId: string): void {
    const changed = run(
      this.db,
      `UPDATE notifications SET read_at = COALESCE(read_at, ?), status = 'read'
        WHERE id = ? AND user_id = ? AND channel = 'in_app'`,
      this.clock.now().toISOString(),
      notificationId,
      userId,
    );
    if (changed === 0) throw new DomainError('NOT_FOUND', 'notification not found');
  }

  outbox(page: number, pageSize: number): Page<OutboxEntryDto> {
    const items = all<{ id: string; to_address: string; subject: string; body: string; delivered_at: string }>(
      this.db,
      'SELECT id, to_address, subject, body, delivered_at FROM email_log ORDER BY delivered_at DESC, id DESC LIMIT ? OFFSET ?',
      pageSize,
      offsetFor(page, pageSize),
    ).map((r) => ({ id: r.id, toAddress: r.to_address, subject: r.subject, body: r.body, deliveredAt: r.delivered_at }));
    const total = one<{ n: number }>(this.db, 'SELECT COUNT(*) AS n FROM email_log');
    return { items, page, pageSize, total: total?.n ?? 0 };
  }
}
