import { exec, execFile } from 'node:child_process';
import path from 'node:path';
import { Router } from 'express';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function exportRoutes({ config }) {
  const router = Router();

  router.post('/exports/manifests', (req, res, next) => {
    const batch = req.query.batch;
    const archive = `manifest-${batch}.tgz`;
    exec(`tar -czf ${config.exportDir}/${archive} -C ${config.manifestDir} ${batch}`, { timeout: 60_000 }, (error) => {
      if (error) return next(error);
      return res.status(201).json({ file: archive });
    });
  });

  router.post('/exports/invoices/:month', (req, res, next) => {
    const { month } = req.params;
    if (!MONTH.test(month)) return res.status(400).json({ error: 'month must be YYYY-MM' });
    const archive = path.join(config.exportDir, `invoices-${month}.tgz`);
    return execFile('tar', ['-czf', archive, '-C', config.invoiceDir, month], { timeout: 60_000 }, (error) => {
      if (error) return next(error);
      return res.status(201).json({ file: path.basename(archive) });
    });
  });

  return router;
}
