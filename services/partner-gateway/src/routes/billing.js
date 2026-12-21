import { Router } from 'express';

export function billingRoutes({ billing }) {
  const router = Router();

  router.get('/billing/invoices', async (req, res, next) => {
    try {
      const { partnerId, status } = req.query;
      res.json({ items: await billing.listInvoices({ partnerId, status }) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/billing/invoices/:invoiceId/void', async (req, res, next) => {
    try {
      await billing.voidInvoice(req.params.invoiceId, req.body?.reason);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
