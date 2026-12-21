import { Router } from 'express';
import { requireAdmin } from '../middleware/authenticate.js';
import { parseObjectId } from '../lib/ids.js';

export function adminRoutes({ db, accounts }) {
  const router = Router();

  router.get('/admin/partners', requireAdmin, async (_req, res, next) => {
    try {
      res.json({ items: await db.partners.find({}, { projection: { inviteCode: 0 } }).limit(500).toArray() });
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/partners/:partnerId/suspend', requireAdmin, async (req, res, next) => {
    try {
      const _id = parseObjectId(req.params.partnerId, 'partner id');
      await db.partners.updateOne({ _id }, { $set: { status: 'suspended', suspendedAt: new Date() } });
      await db.audit.insertOne({ type: 'partner.suspended', partnerId: _id, by: req.partner.userId, at: new Date() });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/partners/:partnerId/api-keys', async (req, res, next) => {
    try {
      const partnerId = parseObjectId(req.params.partnerId, 'partner id');
      const issued = await accounts.issueApiKey(partnerId, req.body?.label);
      await db.audit.insertOne({ type: 'api_key.issued', partnerId, by: req.partner.userId, at: new Date() });
      res.status(201).json(issued);
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/audit', requireAdmin, async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      res.json({ items: await db.audit.find({}).sort({ at: -1 }).limit(limit).toArray() });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
