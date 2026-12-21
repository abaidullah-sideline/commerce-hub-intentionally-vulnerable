import { Router } from 'express';
import { accountOrdersQuery, adminOrdersQuery, orderNumberParam, orderTransitionRequest } from '@commerce-hub/contracts';
import { requirePermission, requireUser } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam, parseQuery } from '../../platform/http.ts';
import type { OrderService } from './service.ts';

export function orderRoutes(orders: OrderService): Router {
  const router = Router();

  /* customer */
  router.get('/account/orders', requireUser, (req, res) => {
    const q = parseQuery(accountOrdersQuery, req);
    res.json(orders.listForUser(currentUserId(req), q.page, q.pageSize));
  });

  router.get('/account/orders/:number', requireUser, (req, res) => {
    res.json({ order: orders.detailForUser(currentUserId(req), parseParam(orderNumberParam, req, 'number')) });
  });

  router.post('/account/orders/:number/cancel', requireUser, async (req, res) => {
    res.json({ order: await orders.cancelByCustomer(currentUserId(req), parseParam(orderNumberParam, req, 'number')) });
  });

  /* staff */
  router.get('/admin/orders', requirePermission('orders:read_all'), (req, res) => {
    res.json(orders.adminList(parseQuery(adminOrdersQuery, req)));
  });

  router.get('/admin/orders/:number', requirePermission('orders:read_all'), (req, res) => {
    res.json({ order: orders.adminDetail(parseParam(orderNumberParam, req, 'number')) });
  });

  router.post('/admin/orders/:number/transition', requirePermission('orders:manage'), async (req, res) => {
    const body = parseBody(orderTransitionRequest, req);
    const order = await orders.transitionByStaff(currentUserId(req), parseParam(orderNumberParam, req, 'number'), body.to, body.note ?? null);
    res.json({ order });
  });

  return router;
}
