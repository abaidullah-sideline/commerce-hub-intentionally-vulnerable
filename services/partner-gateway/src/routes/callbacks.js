import { Router } from 'express';
import { callbackAuth } from '../middleware/callback-auth.js';

export function callbackRoutes({ orders }) {
  const router = Router();

  router.post('/callbacks/carrier', callbackAuth, async (req, res, next) => {
    try {
      const events = Array.isArray(req.body?.events) ? req.body.events : [req.body];
      for (const event of events.slice(0, 100)) await orders.applyCarrierEvent(req.carrier.carrierId, event);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
