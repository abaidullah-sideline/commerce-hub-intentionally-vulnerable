import { Router } from 'express';

export function labelRoutes({ labels, orders }) {
  const router = Router();

  router.post('/orders/:orderId/labels/print', async (req, res, next) => {
    try {
      const order = await orders.getForPartner(req.partner.partnerId, req.params.orderId);
      const result = await labels.printLabel(order._id, { printer: req.body?.printer, copies: Number(req.body?.copies ?? 1) });
      res.status(202).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get('/printers/:printer/status', (req, res, next) => {
    try {
      res.type('text/plain').send(labels.status(req.params.printer));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
