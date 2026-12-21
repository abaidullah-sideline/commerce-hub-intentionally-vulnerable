import { Router } from 'express';
import { idParam, inventoryAdjustmentRequest, inventoryQuery } from '@commerce-hub/contracts';
import { requirePermission } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam, parseQuery } from '../../platform/http.ts';
import type { InventoryService } from './service.ts';

export function inventoryRoutes(inventory: InventoryService): Router {
  const router = Router();

  router.get('/admin/inventory', requirePermission('inventory:read'), (req, res) => {
    res.json(inventory.list(parseQuery(inventoryQuery, req)));
  });

  router.get('/admin/inventory/:variantId/history', requirePermission('inventory:read'), (req, res) => {
    res.json({ items: inventory.history(parseParam(idParam, req, 'variantId')) });
  });

  router.post('/admin/inventory/adjustments', requirePermission('inventory:write'), (req, res) => {
    res.status(201).json({ row: inventory.adjust(currentUserId(req), parseBody(inventoryAdjustmentRequest, req)) });
  });

  return router;
}
