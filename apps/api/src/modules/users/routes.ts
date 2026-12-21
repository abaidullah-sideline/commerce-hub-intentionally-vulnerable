import { Router } from 'express';
import { adminCustomersQuery, adminUsersQuery, adminUserUpdate, idParam } from '@commerce-hub/contracts';
import { requirePermission } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam, parseQuery } from '../../platform/http.ts';
import type { UserAdminService } from './service.ts';

export function userRoutes(users: UserAdminService): Router {
  const router = Router();

  router.get('/admin/customers', requirePermission('customers:read'), (req, res) => {
    res.json(users.customers(parseQuery(adminCustomersQuery, req)));
  });

  router.get('/admin/customers/:id', requirePermission('customers:read'), (req, res) => {
    res.json(users.customer(parseParam(idParam, req, 'id')));
  });

  router.get('/admin/users', requirePermission('users:manage'), (req, res) => {
    res.json(users.users(parseQuery(adminUsersQuery, req)));
  });

  router.patch('/admin/users/:id', requirePermission('users:manage'), (req, res) => {
    res.json({ user: users.update(currentUserId(req), parseParam(idParam, req, 'id'), parseBody(adminUserUpdate, req)) });
  });

  return router;
}
