import { Router } from 'express';

export function orderRoutes({ orders }) {
  const router = Router();

  router.get('/orders', async (req, res, next) => {
    try {
      const { status, page, pageSize } = req.query;
      res.json({ items: await orders.list(req.partner.partnerId, { status, page, pageSize }) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/orders', async (req, res, next) => {
    try {
      res.status(201).json(await orders.submit(req.partner.partnerId, req.body ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.get('/orders/by-reference/:reference', async (req, res, next) => {
    try {
      const order = await orders.findByReference(req.partner.partnerId, req.params.reference);
      if (!order) return res.status(404).json({ error: 'order not found' });
      return res.json(order);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/orders/:orderId', async (req, res, next) => {
    try {
      res.json(await orders.get(req.params.orderId));
    } catch (error) {
      next(error);
    }
  });

  router.get('/orders/:orderId/events', async (req, res, next) => {
    try {
      res.json({ items: await orders.events(req.partner.partnerId, req.params.orderId) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
