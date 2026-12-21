import { Router } from 'express';
import { checkoutQuoteRequest, idempotencyKeyHeader, placeOrderRequest } from '@commerce-hub/contracts';
import { requireUser } from '../../platform/auth.ts';
import { currentUserId, parse, parseBody } from '../../platform/http.ts';
import type { RateLimiter } from '../../platform/rate-limit.ts';
import type { CheckoutService } from './service.ts';

export function checkoutRoutes(checkout: CheckoutService, limiter: RateLimiter): Router {
  const router = Router();
  router.use('/checkout', requireUser);

  router.get('/checkout/options', (req, res) => {
    res.json(checkout.options(currentUserId(req)));
  });

  router.post('/checkout/quote', (req, res) => {
    res.json({ quote: checkout.quote(currentUserId(req), parseBody(checkoutQuoteRequest, req)) });
  });

  router.post(
    '/checkout',
    limiter.middleware((req) => `checkout:${req.session?.user?.id ?? 'anonymous'}`),
    async (req, res) => {
      const key = parse(idempotencyKeyHeader, req.headers['idempotency-key']);
      const order = await checkout.placeOrder(currentUserId(req), parseBody(placeOrderRequest, req), key);
      res.status(201).json({ order });
    },
  );

  return router;
}
