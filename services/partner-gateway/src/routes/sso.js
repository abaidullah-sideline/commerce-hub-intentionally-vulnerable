import { randomBytes } from 'node:crypto';
import { Router } from 'express';

const LOCAL_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/?=&%]*$/;

export function ssoRoutes({ sso }) {
  const router = Router();

  router.get('/sso/start', (req, res) => {
    const state = randomBytes(16).toString('hex');
    req.session.ssoState = state;
    req.session.ssoNext = typeof req.query.next === 'string' ? req.query.next : undefined;
    res.redirect(sso.authorizeUrl(state));
  });

  router.get('/sso/callback', async (req, res, next) => {
    try {
      const { code, state } = req.query;
      if (typeof state !== 'string' || state !== req.session.ssoState) return res.status(400).send('Sign-in expired, please try again.');
      const nextUrl = req.session.ssoNext;
      const user = await sso.exchange(String(code));
      req.session.regenerate((err) => {
        if (err) return next(err);
        req.session.userId = String(user._id);
        req.session.partnerId = String(user.partnerId);
        return res.redirect(nextUrl || '/portal');
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/sso/logout', (req, res) => {
    const requested = req.body?.returnTo;
    const target = typeof requested === 'string' && LOCAL_PATH.test(requested) ? requested : '/';
    req.session.destroy(() => res.redirect(target));
  });

  return router;
}
