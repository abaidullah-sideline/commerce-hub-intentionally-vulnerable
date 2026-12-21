import { Router, type Response } from 'express';
import { salesReportQuery, topProductsQuery, valuationQuery } from '@commerce-hub/contracts';
import { requirePermission, requireStaff } from '../../platform/auth.ts';
import { parseQuery } from '../../platform/http.ts';
import type { ReportingService } from './service.ts';

function sendCsv(res: Response, filename: string, body: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(body);
}

export function reportingRoutes(reporting: ReportingService): Router {
  const router = Router();
  const canRead = requirePermission('reports:read');

  router.get('/admin/dashboard', requireStaff, (_req, res) => {
    res.json(reporting.dashboard());
  });

  router.get('/admin/reports/sales', canRead, (req, res) => {
    const q = parseQuery(salesReportQuery, req);
    const report = reporting.sales(q.from, q.to, q.granularity);
    if (q.format === 'csv') return sendCsv(res, `sales-${q.from}-to-${q.to}.csv`, reporting.salesCsv(report));
    res.json(report);
  });

  router.get('/admin/reports/top-products', canRead, (req, res) => {
    const q = parseQuery(topProductsQuery, req);
    const items = reporting.topProducts(q.from, q.to, q.by, q.limit);
    if (q.format === 'csv') return sendCsv(res, `top-products-${q.from}-to-${q.to}.csv`, reporting.topProductsCsv(items));
    res.json({ items });
  });

  router.get('/admin/reports/inventory-valuation', canRead, (req, res) => {
    const q = parseQuery(valuationQuery, req);
    const result = reporting.valuation();
    if (q.format === 'csv') return sendCsv(res, 'inventory-valuation.csv', reporting.valuationCsv(result.items));
    res.json(result);
  });

  return router;
}
