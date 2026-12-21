import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Category, Product, ProductStatus, Variant, VariantStatus } from '@commerce-hub/domain';
import { all, bool, likePattern, one, run } from '../../platform/sql.ts';

export interface ProductRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  category_id: string;
  brand: string;
  status: ProductStatus;
  is_final_sale: number;
  created_at: string;
  updated_at: string;
}

export interface VariantRow {
  id: string;
  product_id: string;
  sku: string;
  title: string;
  options_json: string;
  price_minor: number;
  compare_at_minor: number | null;
  weight_grams: number;
  status: VariantStatus;
  available: number;
}

export interface SummaryRow {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category_slug: string;
  category_name: string;
  from_price: number;
  compare_at: number | null;
  available: number;
  created_at: string;
}

export const toProduct = (r: ProductRow): Product => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  categoryId: r.category_id,
  brand: r.brand,
  status: r.status,
  isFinalSale: bool(r.is_final_sale),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const toVariant = (r: VariantRow): Variant & { available: number } => ({
  id: r.id,
  productId: r.product_id,
  sku: r.sku,
  title: r.title,
  options: JSON.parse(r.options_json) as Record<string, string>,
  priceMinor: r.price_minor,
  compareAtMinor: r.compare_at_minor,
  weightGrams: r.weight_grams,
  status: r.status,
  available: r.available,
});

/** Sort orders are chosen from this fixed map; request values never reach SQL text. */
const SORT_SQL = {
  relevance: 'relevance DESC, p.name ASC',
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'from_price ASC, p.name ASC',
  price_desc: 'from_price DESC, p.name ASC',
  name: 'p.name ASC',
} as const;

export interface SearchFilters {
  q?: string | undefined;
  categoryIds?: string[] | undefined;
  minPrice?: number | undefined;
  maxPrice?: number | undefined;
  sort: keyof typeof SORT_SQL;
  limit: number;
  offset: number;
}

const VARIANT_AVAILABLE_SQL = `COALESCE((SELECT SUM(on_hand - reserved) FROM stock_levels sl WHERE sl.variant_id = v.id), 0)`;

export class CatalogRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  categories(): Category[] {
    return all<{ id: string; slug: string; name: string; description: string; parent_id: string | null; sort_order: number }>(
      this.db,
      'SELECT id, slug, name, description, parent_id, sort_order FROM categories ORDER BY sort_order, name',
    ).map((r) => ({ id: r.id, slug: r.slug, name: r.name, description: r.description, parentId: r.parent_id, sortOrder: r.sort_order }));
  }

  /** Searches live products (active, with at least one active variant). Returns rows and the total count. */
  search(filters: SearchFilters): { rows: SummaryRow[]; total: number } {
    const where: string[] = ["p.status = 'active'"];
    const params: SQLInputValue[] = [];
    let relevance = '0';
    const relevanceParams: SQLInputValue[] = [];

    if (filters.q) {
      const pattern = likePattern(filters.q);
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.brand LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern, pattern);
      relevance = "(CASE WHEN p.name LIKE ? ESCAPE '\\' THEN 2 ELSE 0 END + CASE WHEN p.brand LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END)";
      relevanceParams.push(pattern, pattern);
    }
    if (filters.categoryIds && filters.categoryIds.length > 0) {
      where.push(`p.category_id IN (${filters.categoryIds.map(() => '?').join(', ')})`);
      params.push(...filters.categoryIds);
    }

    const having: string[] = [];
    const havingParams: SQLInputValue[] = [];
    if (filters.minPrice !== undefined) {
      having.push('from_price >= ?');
      havingParams.push(filters.minPrice);
    }
    if (filters.maxPrice !== undefined) {
      having.push('from_price <= ?');
      havingParams.push(filters.maxPrice);
    }

    const base = `
      FROM products p
      JOIN categories c ON c.id = p.category_id
      JOIN variants v ON v.product_id = p.id AND v.status = 'active'
      WHERE ${where.join(' AND ')}
      GROUP BY p.id
      ${having.length ? `HAVING ${having.join(' AND ')}` : ''}`;

    const rows = all<SummaryRow>(
      this.db,
      `SELECT p.id, p.slug, p.name, p.brand, c.slug AS category_slug, c.name AS category_name, p.created_at,
              MIN(v.price_minor) AS from_price, MAX(v.compare_at_minor) AS compare_at,
              SUM(${VARIANT_AVAILABLE_SQL}) AS available,
              ${relevance} AS relevance
       ${base}
       ORDER BY ${SORT_SQL[filters.sort]}
       LIMIT ? OFFSET ?`,
      ...relevanceParams,
      ...params,
      ...havingParams,
      filters.limit,
      filters.offset,
    );
    const total = one<{ n: number }>(
      this.db,
      `SELECT COUNT(*) AS n FROM (SELECT p.id, MIN(v.price_minor) AS from_price ${base})`,
      ...params,
      ...havingParams,
    );
    return { rows, total: total?.n ?? 0 };
  }

  productBySlug(slug: string): ProductRow | undefined {
    return one<ProductRow>(this.db, 'SELECT * FROM products WHERE slug = ?', slug);
  }

  productById(id: string): ProductRow | undefined {
    return one<ProductRow>(this.db, 'SELECT * FROM products WHERE id = ?', id);
  }

  variantsFor(productId: string): VariantRow[] {
    return all<VariantRow>(
      this.db,
      `SELECT v.*, ${VARIANT_AVAILABLE_SQL} AS available FROM variants v WHERE v.product_id = ? ORDER BY v.price_minor, v.sku`,
      productId,
    );
  }

  variantById(id: string): VariantRow | undefined {
    return one<VariantRow>(this.db, `SELECT v.*, ${VARIANT_AVAILABLE_SQL} AS available FROM variants v WHERE v.id = ?`, id);
  }

  skuExists(sku: string): boolean {
    return one(this.db, 'SELECT 1 AS x FROM variants WHERE sku = ?', sku) !== undefined;
  }

  slugExists(slug: string, exceptId?: string): boolean {
    return one(this.db, 'SELECT 1 AS x FROM products WHERE slug = ? AND id != ?', slug, exceptId ?? '') !== undefined;
  }

  categoryExists(id: string): boolean {
    return one(this.db, 'SELECT 1 AS x FROM categories WHERE id = ?', id) !== undefined;
  }

  adminList(filters: { q?: string | undefined; status?: ProductStatus | undefined; limit: number; offset: number }): { rows: ProductRow[]; total: number } {
    const where: string[] = ['1 = 1'];
    const params: SQLInputValue[] = [];
    if (filters.q) {
      const pattern = likePattern(filters.q);
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.slug LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.sku LIKE ? ESCAPE '\\'))");
      params.push(pattern, pattern, pattern);
    }
    if (filters.status) {
      where.push('p.status = ?');
      params.push(filters.status);
    }
    const rows = all<ProductRow>(
      this.db,
      `SELECT p.* FROM products p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      ...params,
      filters.limit,
      filters.offset,
    );
    const total = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM products p WHERE ${where.join(' AND ')}`, ...params);
    return { rows, total: total?.n ?? 0 };
  }

  insertProduct(p: Product): void {
    run(
      this.db,
      `INSERT INTO products (id, slug, name, description, category_id, brand, status, is_final_sale, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.id,
      p.slug,
      p.name,
      p.description,
      p.categoryId,
      p.brand,
      p.status,
      p.isFinalSale ? 1 : 0,
      p.createdAt,
      p.updatedAt,
    );
  }

  updateProduct(p: Product): void {
    run(
      this.db,
      `UPDATE products SET slug = ?, name = ?, description = ?, category_id = ?, brand = ?, status = ?, is_final_sale = ?, updated_at = ?
       WHERE id = ?`,
      p.slug,
      p.name,
      p.description,
      p.categoryId,
      p.brand,
      p.status,
      p.isFinalSale ? 1 : 0,
      p.updatedAt,
      p.id,
    );
  }

  insertVariant(v: Variant): void {
    run(
      this.db,
      `INSERT INTO variants (id, product_id, sku, title, options_json, price_minor, compare_at_minor, weight_grams, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      v.id,
      v.productId,
      v.sku,
      v.title,
      JSON.stringify(v.options),
      v.priceMinor,
      v.compareAtMinor,
      v.weightGrams,
      v.status,
    );
  }

  updateVariant(v: Variant): void {
    run(
      this.db,
      `UPDATE variants SET title = ?, options_json = ?, price_minor = ?, compare_at_minor = ?, weight_grams = ?, status = ? WHERE id = ?`,
      v.title,
      JSON.stringify(v.options),
      v.priceMinor,
      v.compareAtMinor,
      v.weightGrams,
      v.status,
      v.id,
    );
  }

  touchProduct(id: string, at: string): void {
    run(this.db, 'UPDATE products SET updated_at = ? WHERE id = ?', at, id);
  }
}
