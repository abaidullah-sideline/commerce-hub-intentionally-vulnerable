import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import { DomainError } from '@commerce-hub/domain';
import type { Clock } from '../../platform/clock.ts';
import type { Logger } from '../../platform/logger.ts';
import type { OrderService } from '../orders/service.ts';

export const SIGNATURE_HEADER = 'simpay-signature';
export const SIGNATURE_TOLERANCE_SECONDS = 300;

const eventSchema = z.object({
  id: z.string().min(8).max(64),
  type: z.enum(['authorization.approved', 'authorization.declined']),
  providerRef: z.string().regex(/^simpay_[A-Za-z0-9_-]{6,40}$/),
});

/** Computes the signature the simulated provider attaches: HMAC-SHA256 over `${timestamp}.${rawBody}`. */
export function signPayload(secret: string, timestamp: number, rawBody: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
}

/** Parses `t=<unix seconds>,v1=<hex>` and verifies it in constant time within the replay window. */
export function verifySignature(secret: string, header: string | undefined, rawBody: string, nowSeconds: number): boolean {
  if (!header) return false;
  const parts = new Map(
    header.split(',').map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()] as const;
    }),
  );
  const timestamp = Number(parts.get('t'));
  const provided = parts.get('v1') ?? '';
  if (!Number.isInteger(timestamp) || Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;
  const expected = Buffer.from(signPayload(secret, timestamp, rawBody), 'hex');
  return timingSafeEqual(expected, Buffer.from(provided, 'hex'));
}

/**
 * Receives (simulated) payment-provider notifications. Mounted before the
 * JSON parser and CSRF middleware because it authenticates with an HMAC
 * signature over the raw body rather than a browser session.
 */
export function paymentWebhookRoutes(deps: { orders: OrderService; secret: string; clock: Clock; logger: Logger }): Router {
  const router = Router();
  router.post('/payments/simpay/webhook', express.raw({ type: 'application/json', limit: '16kb' }), (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const now = Math.floor(deps.clock.now().getTime() / 1000);
    if (!verifySignature(deps.secret, req.header(SIGNATURE_HEADER), raw, now)) {
      throw new DomainError('UNAUTHENTICATED', 'invalid webhook signature');
    }
    let event: z.infer<typeof eventSchema>;
    try {
      event = eventSchema.parse(JSON.parse(raw));
    } catch {
      throw new DomainError('VALIDATION', 'malformed webhook event');
    }
    const result = deps.orders.resolvePendingPayment(event.providerRef, event.type === 'authorization.approved' ? 'succeeded' : 'declined');
    deps.logger.info({ eventId: event.id, type: event.type, result }, 'payment webhook processed');
    res.json({ received: true, result });
  });
  return router;
}
