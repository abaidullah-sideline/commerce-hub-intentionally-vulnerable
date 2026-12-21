import { Router } from 'express';
import { idParam, notificationsQuery, outboxQuery } from '@commerce-hub/contracts';
import { requirePermission, requireUser } from '../../platform/auth.ts';
import { currentUserId, parseParam, parseQuery } from '../../platform/http.ts';
import type { NotificationService } from './service.ts';

export function notificationRoutes(notifications: NotificationService): Router {
  const router = Router();

  router.get('/account/notifications', requireUser, (req, res) => {
    const q = parseQuery(notificationsQuery, req);
    res.json(notifications.listForUser(currentUserId(req), q.page, q.pageSize, q.unreadOnly ?? false));
  });

  router.post('/account/notifications/:id/read', requireUser, (req, res) => {
    notifications.markRead(currentUserId(req), parseParam(idParam, req, 'id'));
    res.status(204).end();
  });

  router.get('/admin/outbox', requirePermission('outbox:read'), (req, res) => {
    const q = parseQuery(outboxQuery, req);
    res.json(notifications.outbox(q.page, q.pageSize));
  });

  return router;
}
