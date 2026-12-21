import { Router } from 'express';
import {
  adminProductQuery,
  idParam,
  productInput,
  productSearchQuery,
  productUpdate,
  slugParam,
  variantInput,
  variantUpdate,
} from '@commerce-hub/contracts';
import { requirePermission } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam, parseQuery } from '../../platform/http.ts';
import type { CatalogService } from './service.ts';

export function catalogRoutes(catalog: CatalogService): Router {
  const router = Router();

  router.get('/catalog/categories', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ categories: catalog.categoryTree() });
  });

  router.get('/catalog/products', (req, res) => {
    res.json(catalog.search(parseQuery(productSearchQuery, req)));
  });

  router.get('/catalog/products/:slug', (req, res) => {
    res.json({ product: catalog.productDetail(parseParam(slugParam, req, 'slug')) });
  });

  /* admin */
  const canWrite = requirePermission('catalog:write');

  router.get('/admin/products', canWrite, (req, res) => {
    const q = parseQuery(adminProductQuery, req);
    res.json(catalog.adminList(q));
  });

  router.get('/admin/products/:id', canWrite, (req, res) => {
    res.json({ product: catalog.adminGet(parseParam(idParam, req, 'id')) });
  });

  router.post('/admin/products', canWrite, (req, res) => {
    const product = catalog.create(currentUserId(req), parseBody(productInput, req));
    res.status(201).json({ product });
  });

  router.patch('/admin/products/:id', canWrite, (req, res) => {
    res.json({ product: catalog.update(currentUserId(req), parseParam(idParam, req, 'id'), parseBody(productUpdate, req)) });
  });

  router.post('/admin/products/:id/variants', canWrite, (req, res) => {
    const product = catalog.addVariant(currentUserId(req), parseParam(idParam, req, 'id'), parseBody(variantInput, req));
    res.status(201).json({ product });
  });

  router.patch('/admin/variants/:id', canWrite, (req, res) => {
    res.json({ product: catalog.updateVariant(currentUserId(req), parseParam(idParam, req, 'id'), parseBody(variantUpdate, req)) });
  });

  return router;
}
