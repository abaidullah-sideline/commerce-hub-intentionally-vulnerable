import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { newId, withTransaction } from '@commerce-hub/db';
import {
  allocateStock,
  applyAdjustment,
  available,
  DomainError,
  isLowStock,
  type AdjustmentReason,
  type Allocation,
  type AllocationRequest,
  type StockLevel,
} from '@commerce-hub/domain';
import type { InventoryAdjustmentDto, InventoryAdjustmentRequest, InventoryRowDto, Page } from '@commerce-hub/contracts';
import type { AuditLog } from '../../adapters/audit-log.ts';
import type { Clock } from '../../platform/clock.ts';
import { offsetFor } from '../../platform/http.ts';
import { all, likePattern, one, run } from '../../platform/sql.ts';

interface InventoryRow {
  variant_id: string;
  sku: string;
  product_name: string;
  variant_title: string;
  warehouse_id: string;
  warehouse_code: string;
  on_hand: number;
  reserved: number;
  reorder_point: number;
}

const toDto = (r: InventoryRow): InventoryRowDto => {
  const level: StockLevel = { variantId: r.variant_id, warehouseId: r.warehouse_id, onHand: r.on_hand, reserved: r.reserved, reorderPoint: r.reorder_point };
  return {
    variantId: r.variant_id,
    sku: r.sku,
    productName: r.product_name,
    variantTitle: r.variant_title,
    warehouseId: r.warehouse_id,
    warehouseCode: r.warehouse_code,
    onHand: r.on_hand,
    reserved: r.reserved,
    available: available(level),
    reorderPoint: r.reorder_point,
    low: isLowStock(level),
  };
};

const ROW_SELECT = `
  SELECT sl.variant_id, v.sku, p.name AS product_name, v.title AS variant_title, sl.warehouse_id, w.code AS warehouse_code,
         sl.on_hand, sl.reserved, sl.reorder_point
    FROM stock_levels sl
    JOIN variants v ON v.id = sl.variant_id
    JOIN products p ON p.id = v.product_id
    JOIN warehouses w ON w.id = sl.warehouse_id`;

export interface StockMovement {
  variantId: string;
  warehouseId: string;
  quantity: number;
}

/**
 * Owns stock levels. Reservation, release and consumption are expressed as
 * guarded single-statement updates so concurrent checkouts can never
 * over-reserve, even across processes.
 */
export class InventoryService {
  private readonly db: DatabaseSync;
  private readonly audit: AuditLog;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, audit: AuditLog, clock: Clock) {
    this.db = db;
    this.audit = audit;
    this.clock = clock;
  }

  list(query: { q?: string | undefined; warehouse?: string | undefined; lowOnly?: boolean | undefined; page: number; pageSize: number }): Page<InventoryRowDto> {
    const where: string[] = ['1 = 1'];
    const params: SQLInputValue[] = [];
    if (query.q) {
      const pattern = likePattern(query.q);
      where.push("(v.sku LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern);
    }
    if (query.warehouse) {
      where.push('w.code = ?');
      params.push(query.warehouse);
    }
    if (query.lowOnly) where.push('(sl.on_hand - sl.reserved) <= sl.reorder_point');
    const filter = where.join(' AND ');
    const rows = all<InventoryRow>(
      this.db,
      `${ROW_SELECT} WHERE ${filter} ORDER BY (sl.on_hand - sl.reserved) - sl.reorder_point ASC, v.sku, w.code LIMIT ? OFFSET ?`,
      ...params,
      query.pageSize,
      offsetFor(query.page, query.pageSize),
    );
    const total = one<{ n: number }>(
      this.db,
      `SELECT COUNT(*) AS n FROM stock_levels sl JOIN variants v ON v.id = sl.variant_id JOIN products p ON p.id = v.product_id
         JOIN warehouses w ON w.id = sl.warehouse_id WHERE ${filter}`,
      ...params,
    );
    return { items: rows.map(toDto), page: query.page, pageSize: query.pageSize, total: total?.n ?? 0 };
  }

  row(variantId: string, warehouseId: string): InventoryRowDto | null {
    const r = one<InventoryRow>(this.db, `${ROW_SELECT} WHERE sl.variant_id = ? AND sl.warehouse_id = ?`, variantId, warehouseId);
    return r ? toDto(r) : null;
  }

  history(variantId: string): InventoryAdjustmentDto[] {
    return all<{
      id: string; warehouse_code: string; delta: number; reason: AdjustmentReason; note: string | null; actor_name: string | null;
      reference_type: string | null; reference_id: string | null; created_at: string;
    }>(
      this.db,
      `SELECT a.id, w.code AS warehouse_code, a.delta, a.reason, a.note, u.full_name AS actor_name, a.reference_type, a.reference_id, a.created_at
         FROM inventory_adjustments a
         JOIN warehouses w ON w.id = a.warehouse_id
         LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.variant_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 200`,
      variantId,
    ).map((r) => ({
      id: r.id,
      warehouseCode: r.warehouse_code,
      delta: r.delta,
      reason: r.reason,
      note: r.note,
      actorName: r.actor_name,
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      createdAt: r.created_at,
    }));
  }

  /** Manual adjustment from the admin console. Creates the stock row on first receipt into a warehouse. */
  adjust(actorId: string, req: InventoryAdjustmentRequest): InventoryRowDto {
    return withTransaction(this.db, () => {
      if (!one(this.db, 'SELECT 1 AS x FROM variants WHERE id = ?', req.variantId)) throw new DomainError('NOT_FOUND', 'variant not found');
      if (!one(this.db, 'SELECT 1 AS x FROM warehouses WHERE id = ?', req.warehouseId)) throw new DomainError('NOT_FOUND', 'warehouse not found');
      let level = one<{ on_hand: number; reserved: number; reorder_point: number }>(
        this.db,
        'SELECT on_hand, reserved, reorder_point FROM stock_levels WHERE variant_id = ? AND warehouse_id = ?',
        req.variantId,
        req.warehouseId,
      );
      if (!level) {
        run(this.db, 'INSERT INTO stock_levels (variant_id, warehouse_id, on_hand, reserved, reorder_point) VALUES (?, ?, 0, 0, 5)', req.variantId, req.warehouseId);
        level = { on_hand: 0, reserved: 0, reorder_point: 5 };
      }
      const nextOnHand = applyAdjustment(
        { variantId: req.variantId, warehouseId: req.warehouseId, onHand: level.on_hand, reserved: level.reserved, reorderPoint: level.reorder_point },
        req.delta,
        req.reason,
      );
      run(this.db, 'UPDATE stock_levels SET on_hand = ? WHERE variant_id = ? AND warehouse_id = ?', nextOnHand, req.variantId, req.warehouseId);
      this.recordAdjustment(req.variantId, req.warehouseId, req.delta, req.reason, req.note ?? null, actorId, null, null);
      this.audit.record(actorId, 'inventory.adjusted', 'variant', req.variantId, { warehouseId: req.warehouseId, delta: req.delta, reason: req.reason });
      return this.row(req.variantId, req.warehouseId) as InventoryRowDto;
    });
  }

  /** Chooses warehouses and reserves stock for an order. Must be called inside the order transaction. */
  reserve(requests: readonly AllocationRequest[]): Allocation[] {
    const variantIds = [...new Set(requests.map((r) => r.variantId))];
    const levels = all<{ variant_id: string; warehouse_id: string; on_hand: number; reserved: number; reorder_point: number }>(
      this.db,
      `SELECT variant_id, warehouse_id, on_hand, reserved, reorder_point FROM stock_levels
        WHERE variant_id IN (${variantIds.map(() => '?').join(', ')})`,
      ...variantIds,
    ).map((l) => ({ variantId: l.variant_id, warehouseId: l.warehouse_id, onHand: l.on_hand, reserved: l.reserved, reorderPoint: l.reorder_point }));
    const priority = all<{ id: string }>(this.db, 'SELECT id FROM warehouses ORDER BY priority, code').map((w) => w.id);
    const allocations = allocateStock(requests, levels, priority);
    for (const a of allocations) {
      const changed = run(
        this.db,
        'UPDATE stock_levels SET reserved = reserved + ? WHERE variant_id = ? AND warehouse_id = ? AND on_hand - reserved >= ?',
        a.quantity,
        a.variantId,
        a.warehouseId,
        a.quantity,
      );
      if (changed !== 1) throw new DomainError('INSUFFICIENT_STOCK', 'stock changed while placing the order; please review your cart');
    }
    return allocations;
  }

  release(movements: readonly StockMovement[]): void {
    for (const m of movements) {
      run(
        this.db,
        'UPDATE stock_levels SET reserved = MAX(0, reserved - ?) WHERE variant_id = ? AND warehouse_id = ?',
        m.quantity,
        m.variantId,
        m.warehouseId,
      );
    }
  }

  /** Converts reservations into on-hand decrements when an order ships. */
  consume(movements: readonly StockMovement[], orderId: string, actorId: string | null): void {
    for (const m of movements) {
      const changed = run(
        this.db,
        `UPDATE stock_levels SET on_hand = on_hand - ?, reserved = reserved - ?
          WHERE variant_id = ? AND warehouse_id = ? AND reserved >= ? AND on_hand >= ?`,
        m.quantity,
        m.quantity,
        m.variantId,
        m.warehouseId,
        m.quantity,
        m.quantity,
      );
      if (changed !== 1) throw new DomainError('CONFLICT', 'reserved stock is inconsistent for this shipment');
      this.recordAdjustment(m.variantId, m.warehouseId, -m.quantity, 'shipment', null, actorId, 'order', orderId);
    }
  }

  restock(movements: readonly StockMovement[], returnId: string, actorId: string | null): void {
    for (const m of movements) {
      const changed = run(this.db, 'UPDATE stock_levels SET on_hand = on_hand + ? WHERE variant_id = ? AND warehouse_id = ?', m.quantity, m.variantId, m.warehouseId);
      if (changed === 0) {
        run(this.db, 'INSERT INTO stock_levels (variant_id, warehouse_id, on_hand, reserved, reorder_point) VALUES (?, ?, ?, 0, 5)', m.variantId, m.warehouseId, m.quantity);
      }
      this.recordAdjustment(m.variantId, m.warehouseId, m.quantity, 'return_restock', null, actorId, 'return', returnId);
    }
  }

  availableByVariant(variantIds: readonly string[]): Map<string, number> {
    if (variantIds.length === 0) return new Map();
    const rows = all<{ variant_id: string; available: number }>(
      this.db,
      `SELECT variant_id, SUM(MAX(0, on_hand - reserved)) AS available FROM stock_levels
        WHERE variant_id IN (${variantIds.map(() => '?').join(', ')}) GROUP BY variant_id`,
      ...variantIds,
    );
    return new Map(rows.map((r) => [r.variant_id, r.available]));
  }

  private recordAdjustment(
    variantId: string,
    warehouseId: string,
    delta: number,
    reason: AdjustmentReason,
    note: string | null,
    actorId: string | null,
    referenceType: string | null,
    referenceId: string | null,
  ): void {
    run(
      this.db,
      `INSERT INTO inventory_adjustments (id, variant_id, warehouse_id, delta, reason, note, actor_user_id, reference_type, reference_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId('adj'),
      variantId,
      warehouseId,
      delta,
      reason,
      note,
      actorId,
      referenceType,
      referenceId,
      this.clock.now().toISOString(),
    );
  }
}
