import path from 'node:path';
import { Router } from 'express';

export function documentRoutes({ config }) {
  const router = Router();

  router.get('/documents/:name', (req, res, next) => {
    const file = path.join(config.documentsDir, String(req.partner.partnerId), req.params.name);
    res.sendFile(file, (error) => {
      if (error) next(error);
    });
  });

  router.get('/statements/:name', (req, res, next) => {
    const root = path.join(config.statementsDir ?? config.documentsDir, String(req.partner.partnerId), 'statements');
    res.sendFile(path.basename(req.params.name), { root, dotfiles: 'deny' }, (error) => {
      if (error) next(error);
    });
  });

  return router;
}
