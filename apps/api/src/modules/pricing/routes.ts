import { Router } from 'express';
import { idParam, promotionInput, promotionUpdate } from '@commerce-hub/contracts';
import { requirePermission } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam } from '../../platform/http.ts';
import type { PricingService } from './service.ts';

export function pricingRoutes(pricing: PricingService): Router {
  const router = Router();
  const canWrite = requirePermission('pricing:write');

  router.get('/admin/promotions', canWrite, (_req, res) => {
    res.json({ items: pricing.list() });
  });

  router.post('/admin/promotions', canWrite, (req, res) => {
    res.status(201).json({ promotion: pricing.create(currentUserId(req), parseBody(promotionInput, req)) });
  });

  router.patch('/admin/promotions/:id', canWrite, (req, res) => {
    res.json({ promotion: pricing.update(currentUserId(req), parseParam(idParam, req, 'id'), parseBody(promotionUpdate, req)) });
  });

  return router;
}
