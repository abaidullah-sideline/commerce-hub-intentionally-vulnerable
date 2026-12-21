import { DomainError } from './errors.ts';

export const PRODUCT_STATUSES = ['draft', 'active', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const VARIANT_STATUSES = ['active', 'inactive'] as const;
export type VariantStatus = (typeof VARIANT_STATUSES)[number];

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  parentId: string | null;
  sortOrder: number;
}

export interface Variant {
  id: string;
  productId: string;
  sku: string;
  title: string;
  options: Record<string, string>;
  priceMinor: number;
  compareAtMinor: number | null;
  weightGrams: number;
  status: VariantStatus;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  description: string;
  categoryId: string;
  brand: string;
  status: ProductStatus;
  isFinalSale: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductWithVariants extends Product {
  variants: Variant[];
}

const SKU_PATTERN = /^[A-Z0-9]{2,8}(?:-[A-Z0-9]{1,8}){1,4}$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(input: string): string {
  const slug = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  if (!slug) throw new DomainError('VALIDATION', 'cannot derive a slug from an empty name');
  return slug;
}

export function isValidSlug(slug: string): boolean {
  return slug.length <= 80 && SLUG_PATTERN.test(slug);
}

export function isValidSku(sku: string): boolean {
  return SKU_PATTERN.test(sku);
}

/** A variant can be added to a cart only if both it and its product are live. */
export function isPurchasable(product: Pick<Product, 'status'>, variant: Pick<Variant, 'status'>): boolean {
  return product.status === 'active' && variant.status === 'active';
}

export function assertVariantPricing(variant: Pick<Variant, 'priceMinor' | 'compareAtMinor'>): void {
  if (!Number.isSafeInteger(variant.priceMinor) || variant.priceMinor < 0) {
    throw new DomainError('VALIDATION', 'price must be a non-negative integer amount');
  }
  if (variant.compareAtMinor !== null && variant.compareAtMinor <= variant.priceMinor) {
    throw new DomainError('VALIDATION', 'compare-at price must be greater than the selling price');
  }
}

const PRODUCT_TRANSITIONS: Record<ProductStatus, readonly ProductStatus[]> = {
  draft: ['active', 'archived'],
  active: ['draft', 'archived'],
  archived: ['draft'],
};

export function assertProductTransition(from: ProductStatus, to: ProductStatus): void {
  if (from === to) return;
  if (!PRODUCT_TRANSITIONS[from].includes(to)) {
    throw new DomainError('INVALID_TRANSITION', `product cannot move from ${from} to ${to}`);
  }
}

/** Builds a breadcrumb path (root first) for a category, guarding against cycles. */
export function categoryPath(categoryId: string, byId: ReadonlyMap<string, Category>): Category[] {
  const path: Category[] = [];
  const seen = new Set<string>();
  let current = byId.get(categoryId);
  while (current) {
    if (seen.has(current.id)) throw new DomainError('CONFLICT', 'category hierarchy contains a cycle');
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

/** Returns the id of the category and every descendant, for subtree filtering. */
export function descendantCategoryIds(rootId: string, categories: readonly Category[]): string[] {
  const children = new Map<string, string[]>();
  for (const c of categories) {
    if (!c.parentId) continue;
    const list = children.get(c.parentId) ?? [];
    list.push(c.id);
    children.set(c.parentId, list);
  }
  const result: string[] = [];
  const queue = [rootId];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    queue.push(...(children.get(id) ?? []));
  }
  return result;
}
