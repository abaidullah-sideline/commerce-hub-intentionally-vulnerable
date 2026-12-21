import { Router } from 'express';
import { addCartLineRequest, applyCouponRequest, idParam, updateCartLineRequest } from '@commerce-hub/contracts';
import { parseBody, parseParam } from '../../platform/http.ts';
import type { SessionManager } from '../../platform/session.ts';
import { cartOwnerFor, cartOwnerOf, type CartService } from './service.ts';

/**
 * Cart endpoints work for guests and customers. Mutations create an
 * anonymous session on first use so a guest cart survives page loads.
 */
export function cartRoutes(cart: CartService, sessions: SessionManager): Router {
  const router = Router();

  router.get('/cart', (req, res) => {
    res.json(cart.view(cartOwnerFor(req.session)));
  });

  router.post('/cart/lines', (req, res) => {
    const body = parseBody(addCartLineRequest, req);
    const owner = cartOwnerOf(sessions.ensure(req, res));
    res.status(201).json(cart.add(owner, body.variantId, body.quantity));
  });

  router.patch('/cart/lines/:lineId', (req, res) => {
    const { quantity } = parseBody(updateCartLineRequest, req);
    const owner = cartOwnerOf(sessions.ensure(req, res));
    res.json(cart.update(owner, parseParam(idParam, req, 'lineId'), quantity));
  });

  router.delete('/cart/lines/:lineId', (req, res) => {
    const owner = cartOwnerOf(sessions.ensure(req, res));
    res.json(cart.remove(owner, parseParam(idParam, req, 'lineId')));
  });

  router.put('/cart/coupon', (req, res) => {
    const { code } = parseBody(applyCouponRequest, req);
    const owner = cartOwnerOf(sessions.ensure(req, res));
    res.json(cart.applyCoupon(owner, code));
  });

  router.delete('/cart/coupon', (req, res) => {
    const owner = cartOwnerOf(sessions.ensure(req, res));
    res.json(cart.removeCoupon(owner));
  });

  return router;
}
