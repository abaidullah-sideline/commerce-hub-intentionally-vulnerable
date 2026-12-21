import { Router, type Request, type Response } from 'express';
import { loginRequest, registerRequest, type SessionUser } from '@commerce-hub/contracts';
import { normalizeEmail } from '@commerce-hub/domain';
import { parseBody } from '../../platform/http.ts';
import type { Logger } from '../../platform/logger.ts';
import { clientIp, type RateLimiter } from '../../platform/rate-limit.ts';
import type { SessionManager } from '../../platform/session.ts';
import type { CartService } from '../cart/service.ts';
import type { AuthService } from './service.ts';

export interface AuthLimiters {
  login: RateLimiter;
  register: RateLimiter;
}

export function authRoutes(deps: { auth: AuthService; sessions: SessionManager; cart: CartService; limiters: AuthLimiters; logger: Logger }): Router {
  const { auth, sessions, cart, limiters, logger } = deps;
  const router = Router();

  /** Issues a fresh session for the user and carries over any guest cart. */
  function signIn(req: Request, res: Response, user: SessionUser) {
    const { previousIdHash } = sessions.establish(req, res, user.id);
    if (previousIdHash) {
      const dropped = cart.mergeGuestCart(previousIdHash, user.id);
      if (dropped.length > 0) logger.info({ userId: user.id, dropped: dropped.length }, 'guest cart lines dropped on merge');
      sessions.discard(previousIdHash);
    }
  }

  router.post(
    '/auth/register',
    limiters.register.middleware((req) => `register:${clientIp(req)}`),
    async (req, res) => {
      const user = await auth.register(parseBody(registerRequest, req));
      signIn(req, res, user);
      res.status(201).json({ user });
    },
  );

  router.post(
    '/auth/login',
    limiters.login.middleware((req) => {
      const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
      return `login:${clientIp(req)}:${email}`;
    }),
    async (req, res) => {
      const user = await auth.login(parseBody(loginRequest, req));
      signIn(req, res, user);
      res.json({ user });
    },
  );

  router.post('/auth/logout', (req, res) => {
    sessions.destroy(req, res);
    res.status(204).end();
  });

  router.get('/auth/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: req.session?.user ?? null });
  });

  return router;
}
