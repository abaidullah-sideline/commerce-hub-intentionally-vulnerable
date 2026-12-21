import type { DatabaseSync } from 'node:sqlite';
import { newId } from '@commerce-hub/db';
import {
  DomainError,
  normalizeCouponCode,
  priceLines,
  validatePromotionDefinition,
  type PriceQuote,
  type PricingLineInput,
  type Promotion,
  type ShippingMethod,
} from '@commerce-hub/domain';
import type { PromotionDto, promotionInput, promotionUpdate } from '@commerce-hub/contracts';
import type { z } from 'zod';
import type { AuditLog } from '../../adapters/audit-log.ts';
import type { Clock } from '../../platform/clock.ts';
import { all, bool, one, run } from '../../platform/sql.ts';
import type { CatalogService } from '../catalog/service.ts';

interface PromotionRow {
  id: string;
  code: string | null;
  name: string;
  kind: Promotion['kind'];
  value: number;
  min_subtotal_minor: number;
  category_ids_json: string | null;
  stackable: number;
  starts_at: string;
  ends_at: string | null;
  usage_limit: number | null;
  usage_count: number;
  active: number;
}

const toPromotion = (r: PromotionRow): Promotion => ({
  id: r.id,
  code: r.code,
  name: r.name,
  kind: r.kind,
  value: r.value,
  minSubtotalMinor: r.min_subtotal_minor,
  categoryIds: r.category_ids_json ? (JSON.parse(r.category_ids_json) as string[]) : null,
  stackable: bool(r.stackable),
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  usageLimit: r.usage_limit,
  usageCount: r.usage_count,
  active: bool(r.active),
});

const toDto = (p: Promotion): PromotionDto => ({ ...p, categoryIds: p.categoryIds ? [...p.categoryIds] : null });

export interface QuoteInput {
  lines: PricingLineInput[];
  couponCode: string | null;
  shippingMethod: ShippingMethod | null;
  region: string | null;
}

/** Loads promotions and category structure and delegates the arithmetic to the domain pricing engine. */
export class PricingService {
  private readonly db: DatabaseSync;
  private readonly catalog: CatalogService;
  private readonly audit: AuditLog;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, catalog: CatalogService, audit: AuditLog, clock: Clock) {
    this.db = db;
    this.catalog = catalog;
    this.audit = audit;
    this.clock = clock;
  }

  activePromotions(): Promotion[] {
    return all<PromotionRow>(this.db, 'SELECT * FROM promotions WHERE active = 1').map(toPromotion);
  }

  quote(input: QuoteInput): PriceQuote {
    return priceLines(input.lines, {
      now: this.clock.now(),
      promotions: this.activePromotions(),
      couponCode: input.couponCode,
      shippingMethod: input.shippingMethod,
      region: input.region,
      categoryAncestry: this.catalog.categoryAncestry(),
    });
  }

  /** Increments usage for the coupon promotions applied to an order. Must run inside the order transaction. */
  recordUsage(promotionIds: readonly string[]): void {
    for (const id of promotionIds) {
      const changed = run(
        this.db,
        'UPDATE promotions SET usage_count = usage_count + 1 WHERE id = ? AND (usage_limit IS NULL OR usage_count < usage_limit)',
        id,
      );
      if (changed === 0) throw new DomainError('CONFLICT', 'a promotion on this order has just reached its usage limit');
    }
  }

  list(): PromotionDto[] {
    return all<PromotionRow>(this.db, 'SELECT * FROM promotions ORDER BY active DESC, starts_at DESC').map((r) => toDto(toPromotion(r)));
  }

  private assertCategoriesExist(ids: readonly string[] | null): void {
    if (!ids) return;
    const known = new Set(this.catalog.categories().map((c) => c.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length > 0) throw new DomainError('VALIDATION', 'unknown category in promotion scope', { unknown });
  }

  create(actorId: string, input: z.output<typeof promotionInput>): PromotionDto {
    validatePromotionDefinition(input);
    this.assertCategoriesExist(input.categoryIds);
    const code = input.code ? normalizeCouponCode(input.code) : null;
    if (code && one(this.db, 'SELECT 1 AS x FROM promotions WHERE code = ?', code)) {
      throw new DomainError('CONFLICT', 'a promotion with this code already exists');
    }
    const id = newId('promo');
    run(
      this.db,
      `INSERT INTO promotions (id, code, name, kind, value, min_subtotal_minor, category_ids_json, stackable, starts_at, ends_at, usage_limit, usage_count, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      code,
      input.name,
      input.kind,
      input.value,
      input.minSubtotalMinor,
      input.categoryIds ? JSON.stringify(input.categoryIds) : null,
      input.stackable ? 1 : 0,
      input.startsAt,
      input.endsAt,
      input.usageLimit,
      input.active ? 1 : 0,
      this.clock.now().toISOString(),
    );
    this.audit.record(actorId, 'promotion.created', 'promotion', id, { code, kind: input.kind, value: input.value });
    return this.get(id);
  }

  get(id: string): PromotionDto {
    const row = one<PromotionRow>(this.db, 'SELECT * FROM promotions WHERE id = ?', id);
    if (!row) throw new DomainError('NOT_FOUND', 'promotion not found');
    return toDto(toPromotion(row));
  }

  update(actorId: string, id: string, patch: z.output<typeof promotionUpdate>): PromotionDto {
    const current = this.get(id);
    const next = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as PromotionDto;
    validatePromotionDefinition(next);
    this.assertCategoriesExist(next.categoryIds);
    if (next.code && next.code !== current.code && one(this.db, 'SELECT 1 AS x FROM promotions WHERE code = ? AND id != ?', next.code, id)) {
      throw new DomainError('CONFLICT', 'a promotion with this code already exists');
    }
    run(
      this.db,
      `UPDATE promotions SET code = ?, name = ?, kind = ?, value = ?, min_subtotal_minor = ?, category_ids_json = ?, stackable = ?,
              starts_at = ?, ends_at = ?, usage_limit = ?, active = ? WHERE id = ?`,
      next.code,
      next.name,
      next.kind,
      next.value,
      next.minSubtotalMinor,
      next.categoryIds ? JSON.stringify(next.categoryIds) : null,
      next.stackable ? 1 : 0,
      next.startsAt,
      next.endsAt,
      next.usageLimit,
      next.active ? 1 : 0,
      id,
    );
    this.audit.record(actorId, 'promotion.updated', 'promotion', id, { fields: Object.keys(patch) });
    return this.get(id);
  }
}
