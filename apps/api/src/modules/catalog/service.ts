import type { DatabaseSync } from 'node:sqlite';
import { newId, withTransaction } from '@commerce-hub/db';
import {
  assertProductTransition,
  assertVariantPricing,
  categoryPath,
  descendantCategoryIds,
  DomainError,
  isPurchasable,
  slugify,
  type Category,
  type Product,
  type Variant,
} from '@commerce-hub/domain';
import type {
  AdminProductDto,
  CategoryNode,
  Page,
  ProductDetail,
  ProductInput,
  ProductSearchQuery,
  ProductSummary,
  VariantInput,
  productUpdate,
  variantUpdate,
} from '@commerce-hub/contracts';
import type { z } from 'zod';
import type { AuditLog } from '../../adapters/audit-log.ts';
import type { Clock } from '../../platform/clock.ts';
import { offsetFor } from '../../platform/http.ts';
import { CatalogRepository, toProduct, toVariant, type ProductRow } from './repository.ts';

export class CatalogService {
  private readonly db: DatabaseSync;
  private readonly repo: CatalogRepository;
  private readonly audit: AuditLog;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, audit: AuditLog, clock: Clock) {
    this.db = db;
    this.repo = new CatalogRepository(db);
    this.audit = audit;
    this.clock = clock;
  }

  categories(): Category[] {
    return this.repo.categories();
  }

  /** Maps each category id to itself plus its ancestors; used for category-scoped promotions. */
  categoryAncestry(): Map<string, string[]> {
    const cats = this.repo.categories();
    const byId = new Map(cats.map((c) => [c.id, c]));
    return new Map(cats.map((c) => [c.id, categoryPath(c.id, byId).map((p) => p.id).reverse()]));
  }

  categoryTree(): CategoryNode[] {
    const cats = this.repo.categories();
    const build = (parentId: string | null): CategoryNode[] =>
      cats
        .filter((c) => c.parentId === parentId)
        .map((c) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, children: build(c.id) }));
    return build(null);
  }

  search(query: ProductSearchQuery): Page<ProductSummary> {
    let categoryIds: string[] | undefined;
    if (query.category) {
      const cats = this.repo.categories();
      const root = cats.find((c) => c.slug === query.category);
      if (!root) return { items: [], page: query.page, pageSize: query.pageSize, total: 0 };
      categoryIds = descendantCategoryIds(root.id, cats);
    }
    const { rows, total } = this.repo.search({
      q: query.q || undefined,
      categoryIds,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      sort: query.sort,
      limit: query.pageSize,
      offset: offsetFor(query.page, query.pageSize),
    });
    return {
      items: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        brand: r.brand,
        categorySlug: r.category_slug,
        categoryName: r.category_name,
        fromPriceMinor: r.from_price,
        compareAtMinor: r.compare_at,
        inStock: r.available > 0,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Public product page. Draft and archived products are reported as not found. */
  productDetail(slug: string): ProductDetail {
    const row = this.repo.productBySlug(slug);
    if (!row || row.status !== 'active') throw new DomainError('NOT_FOUND', 'product not found');
    const product = toProduct(row);
    const cats = this.repo.categories();
    const variants = this.repo
      .variantsFor(product.id)
      .map(toVariant)
      .filter((v) => isPurchasable(product, v));
    if (variants.length === 0) throw new DomainError('NOT_FOUND', 'product not found');
    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      description: product.description,
      brand: product.brand,
      isFinalSale: product.isFinalSale,
      breadcrumbs: categoryPath(product.categoryId, new Map(cats.map((c) => [c.id, c]))).map((c) => ({ slug: c.slug, name: c.name })),
      variants: variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        title: v.title,
        options: v.options,
        priceMinor: v.priceMinor,
        compareAtMinor: v.compareAtMinor,
        status: v.status,
        available: Math.max(0, v.available),
      })),
    };
  }

  /* ------------------------------------------------------------- admin */

  private toAdminDto(row: ProductRow): AdminProductDto {
    const product = toProduct(row);
    return {
      ...product,
      variants: this.repo.variantsFor(product.id).map((r) => {
        const v = toVariant(r);
        return {
          id: v.id,
          sku: v.sku,
          title: v.title,
          options: v.options,
          priceMinor: v.priceMinor,
          compareAtMinor: v.compareAtMinor,
          status: v.status,
          available: Math.max(0, v.available),
          weightGrams: v.weightGrams,
        };
      }),
    };
  }

  adminList(query: { q?: string | undefined; status?: Product['status'] | undefined; page: number; pageSize: number }): Page<AdminProductDto> {
    const { rows, total } = this.repo.adminList({ q: query.q, status: query.status, limit: query.pageSize, offset: offsetFor(query.page, query.pageSize) });
    return { items: rows.map((r) => this.toAdminDto(r)), page: query.page, pageSize: query.pageSize, total };
  }

  adminGet(id: string): AdminProductDto {
    const row = this.repo.productById(id);
    if (!row) throw new DomainError('NOT_FOUND', 'product not found');
    return this.toAdminDto(row);
  }

  private buildVariant(productId: string, input: VariantInput): Variant {
    const variant: Variant = {
      id: newId('var'),
      productId,
      sku: input.sku,
      title: input.title,
      options: input.options,
      priceMinor: input.priceMinor,
      compareAtMinor: input.compareAtMinor,
      weightGrams: input.weightGrams,
      status: input.status,
    };
    assertVariantPricing(variant);
    if (this.repo.skuExists(variant.sku)) throw new DomainError('CONFLICT', `SKU ${variant.sku} already exists`);
    return variant;
  }

  create(actorId: string, input: ProductInput): AdminProductDto {
    const now = this.clock.now().toISOString();
    const slug = input.slug ?? slugify(input.name);
    if (!this.repo.categoryExists(input.categoryId)) throw new DomainError('VALIDATION', 'category does not exist');
    if (this.repo.slugExists(slug)) throw new DomainError('CONFLICT', 'another product already uses this slug');
    const skus = input.variants.map((v) => v.sku);
    if (new Set(skus).size !== skus.length) throw new DomainError('VALIDATION', 'variant SKUs must be unique');

    const product: Product = {
      id: newId('prd'),
      slug,
      name: input.name,
      description: input.description,
      categoryId: input.categoryId,
      brand: input.brand,
      status: input.status,
      isFinalSale: input.isFinalSale,
      createdAt: now,
      updatedAt: now,
    };
    withTransaction(this.db, () => {
      this.repo.insertProduct(product);
      for (const v of input.variants) this.repo.insertVariant(this.buildVariant(product.id, v));
      this.audit.record(actorId, 'product.created', 'product', product.id, { slug, status: product.status });
    });
    return this.adminGet(product.id);
  }

  update(actorId: string, id: string, patch: z.output<typeof productUpdate>): AdminProductDto {
    const row = this.repo.productById(id);
    if (!row) throw new DomainError('NOT_FOUND', 'product not found');
    const current = toProduct(row);
    const next: Product = {
      ...current,
      name: patch.name ?? current.name,
      slug: patch.slug ?? current.slug,
      description: patch.description ?? current.description,
      categoryId: patch.categoryId ?? current.categoryId,
      brand: patch.brand ?? current.brand,
      status: patch.status ?? current.status,
      isFinalSale: patch.isFinalSale ?? current.isFinalSale,
      updatedAt: this.clock.now().toISOString(),
    };
    assertProductTransition(current.status, next.status);
    if (next.slug !== current.slug && this.repo.slugExists(next.slug, id)) {
      throw new DomainError('CONFLICT', 'another product already uses this slug');
    }
    if (next.categoryId !== current.categoryId && !this.repo.categoryExists(next.categoryId)) {
      throw new DomainError('VALIDATION', 'category does not exist');
    }
    withTransaction(this.db, () => {
      this.repo.updateProduct(next);
      this.audit.record(actorId, 'product.updated', 'product', id, { fields: Object.keys(patch) });
    });
    return this.adminGet(id);
  }

  addVariant(actorId: string, productId: string, input: VariantInput): AdminProductDto {
    if (!this.repo.productById(productId)) throw new DomainError('NOT_FOUND', 'product not found');
    const variant = this.buildVariant(productId, input);
    withTransaction(this.db, () => {
      this.repo.insertVariant(variant);
      this.repo.touchProduct(productId, this.clock.now().toISOString());
      this.audit.record(actorId, 'variant.created', 'variant', variant.id, { sku: variant.sku });
    });
    return this.adminGet(productId);
  }

  updateVariant(actorId: string, variantId: string, patch: z.output<typeof variantUpdate>): AdminProductDto {
    const row = this.repo.variantById(variantId);
    if (!row) throw new DomainError('NOT_FOUND', 'variant not found');
    const current = toVariant(row);
    const next: Variant = {
      ...current,
      title: patch.title ?? current.title,
      options: patch.options ?? current.options,
      priceMinor: patch.priceMinor ?? current.priceMinor,
      compareAtMinor: patch.compareAtMinor !== undefined ? patch.compareAtMinor : current.compareAtMinor,
      weightGrams: patch.weightGrams ?? current.weightGrams,
      status: patch.status ?? current.status,
    };
    assertVariantPricing(next);
    withTransaction(this.db, () => {
      this.repo.updateVariant(next);
      this.repo.touchProduct(current.productId, this.clock.now().toISOString());
      this.audit.record(actorId, 'variant.updated', 'variant', variantId, {
        fields: Object.keys(patch),
        priceChange: next.priceMinor !== current.priceMinor ? { from: current.priceMinor, to: next.priceMinor } : undefined,
      });
    });
    return this.adminGet(current.productId);
  }
}
