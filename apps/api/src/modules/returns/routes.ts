import { Router } from 'express';
import { adminReturnsQuery, createReturnRequest, receiveReturnRequest, returnDecisionRequest, returnNumberParam } from '@commerce-hub/contracts';
import { requirePermission, requireUser } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam, parseQuery } from '../../platform/http.ts';
import type { ReturnsService } from './service.ts';

export function returnRoutes(returns: ReturnsService): Router {
  const router = Router();

  /* customer */
  router.get('/account/returns', requireUser, (req, res) => {
    res.json({ items: returns.listForUser(currentUserId(req)) });
  });

  router.post('/account/returns', requireUser, (req, res) => {
    res.status(201).json({ return: returns.create(currentUserId(req), parseBody(createReturnRequest, req)) });
  });

  router.post('/account/returns/:number/cancel', requireUser, (req, res) => {
    res.json({ return: returns.cancelByCustomer(currentUserId(req), parseParam(returnNumberParam, req, 'number')) });
  });

  /* staff */
  router.get('/admin/returns', requirePermission('returns:decide'), (req, res) => {
    res.json(returns.adminList(parseQuery(adminReturnsQuery, req)));
  });

  router.get('/admin/returns/:number', requirePermission('returns:decide'), (req, res) => {
    res.json({ return: returns.adminGet(parseParam(returnNumberParam, req, 'number')) });
  });

  router.post('/admin/returns/:number/decision', requirePermission('returns:decide'), (req, res) => {
    const body = parseBody(returnDecisionRequest, req);
    res.json({ return: returns.decide(currentUserId(req), parseParam(returnNumberParam, req, 'number'), body.decision, body.note ?? null) });
  });

  router.post('/admin/returns/:number/receive', requirePermission('returns:receive'), async (req, res) => {
    const body = parseBody(receiveReturnRequest, req);
    res.json({ return: await returns.receive(currentUserId(req), parseParam(returnNumberParam, req, 'number'), body.lines) });
  });

  return router;
}
