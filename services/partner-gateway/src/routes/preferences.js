import { Router } from 'express';

export function preferenceRoutes({ preferences }) {
  const router = Router();

  router.get('/preferences', async (req, res, next) => {
    try {
      res.json(await preferences.get(req.partner.partnerId));
    } catch (error) {
      next(error);
    }
  });

  router.patch('/preferences', async (req, res, next) => {
    try {
      res.json(await preferences.update(req.partner.partnerId, req.body ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.patch('/preferences/notifications', async (req, res, next) => {
    try {
      res.json(await preferences.updateNotifications(req.partner.partnerId, req.body ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.put('/preferences/locale', (req, res) => {
    const locale = /^[a-z]{2}-[A-Z]{2}$/.test(String(req.body?.locale)) ? req.body.locale : 'en-US';
    res.cookie('pg.locale', locale, { httpOnly: false, secure: true, sameSite: 'lax', maxAge: 365 * 24 * 3600 * 1000 });
    res.status(204).end();
  });

  return router;
}
