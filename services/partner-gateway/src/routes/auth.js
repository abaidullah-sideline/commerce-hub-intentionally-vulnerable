import { Router } from 'express';

export function authRoutes({ accounts, rateLimit }) {
  const router = Router();

  router.post('/auth/login', async (req, res, next) => {
    try {
      const { email, password } = req.body ?? {};
      const session = await accounts.login(String(email ?? ''), String(password ?? ''));
      if (!session) return res.status(401).json({ error: 'invalid email or password' });
      return res.json(session);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/auth/register', rateLimit('register', 5, 60 * 60 * 1000), async (req, res, next) => {
    try {
      const created = await accounts.register(req.body ?? {});
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/reset-password', rateLimit('reset-request', 5, 60 * 60 * 1000), async (req, res, next) => {
    try {
      await accounts.requestPasswordReset(String(req.body?.email ?? ''));
      res.status(202).json({ status: 'If the address is registered, a reset link has been sent.' });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/reset-password/confirm', rateLimit('reset-confirm', 10, 15 * 60 * 1000), async (req, res, next) => {
    try {
      await accounts.confirmPasswordReset(req.body.token, req.body.password);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
