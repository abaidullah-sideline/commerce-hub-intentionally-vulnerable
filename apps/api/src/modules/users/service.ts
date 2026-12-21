import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { withTransaction } from '@commerce-hub/db';
import { DomainError, type Role } from '@commerce-hub/domain';
import type { AddressDto, AdminUserDto, OrderSummaryDto, Page } from '@commerce-hub/contracts';
import type { AuditLog } from '../../adapters/audit-log.ts';
import type { Clock } from '../../platform/clock.ts';
import { offsetFor } from '../../platform/http.ts';
import type { SessionManager } from '../../platform/session.ts';
import { all, likePattern, one, run } from '../../platform/sql.ts';
import type { AccountService } from '../account/service.ts';
import type { OrderService } from '../orders/service.ts';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  status: 'active' | 'disabled';
  created_at: string;
  order_count?: number;
  lifetime_value?: number;
}

const toDto = (r: UserRow): AdminUserDto => ({
  id: r.id,
  email: r.email,
  fullName: r.full_name,
  role: r.role,
  status: r.status,
  createdAt: r.created_at,
  ...(r.order_count !== undefined ? { orderCount: r.order_count, lifetimeValueMinor: r.lifetime_value ?? 0 } : {}),
});

/** Back-office views of customers (support) and account administration (operations admins). */
export class UserAdminService {
  private readonly db: DatabaseSync;
  private readonly deps: { orders: OrderService; account: AccountService; sessions: SessionManager; audit: AuditLog; clock: Clock };

  constructor(db: DatabaseSync, deps: { orders: OrderService; account: AccountService; sessions: SessionManager; audit: AuditLog; clock: Clock }) {
    this.db = db;
    this.deps = deps;
  }

  customers(query: { q?: string | undefined; page: number; pageSize: number }): Page<AdminUserDto> {
    const where = ["u.role = 'customer'"];
    const params: SQLInputValue[] = [];
    if (query.q) {
      const pattern = likePattern(query.q);
      where.push("(u.email LIKE ? ESCAPE '\\' OR u.full_name LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern);
    }
    const filter = where.join(' AND ');
    const rows = all<UserRow>(
      this.db,
      `SELECT u.id, u.email, u.full_name, u.role, u.status, u.created_at,
              (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS order_count,
              (SELECT COALESCE(SUM(o.total_minor - o.refunded_minor), 0) FROM orders o WHERE o.user_id = u.id AND o.status != 'cancelled') AS lifetime_value
         FROM users u WHERE ${filter} ORDER BY u.created_at DESC, u.id LIMIT ? OFFSET ?`,
      ...params,
      query.pageSize,
      offsetFor(query.page, query.pageSize),
    );
    const total = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM users u WHERE ${filter}`, ...params)?.n ?? 0;
    return { items: rows.map(toDto), page: query.page, pageSize: query.pageSize, total };
  }

  customer(id: string): { customer: AdminUserDto; orders: OrderSummaryDto[]; addresses: AddressDto[] } {
    const row = one<UserRow>(this.db, "SELECT id, email, full_name, role, status, created_at FROM users WHERE id = ? AND role = 'customer'", id);
    if (!row) throw new DomainError('NOT_FOUND', 'customer not found');
    return {
      customer: toDto(row),
      orders: this.deps.orders.listForUser(id, 1, 50).items,
      addresses: this.deps.account.addresses(id),
    };
  }

  users(query: { role?: Role | undefined; q?: string | undefined; page: number; pageSize: number }): Page<AdminUserDto> {
    const where = ['1 = 1'];
    const params: SQLInputValue[] = [];
    if (query.role) {
      where.push('role = ?');
      params.push(query.role);
    }
    if (query.q) {
      const pattern = likePattern(query.q);
      where.push("(email LIKE ? ESCAPE '\\' OR full_name LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern);
    }
    const filter = where.join(' AND ');
    const rows = all<UserRow>(
      this.db,
      `SELECT id, email, full_name, role, status, created_at FROM users WHERE ${filter}
        ORDER BY CASE role WHEN 'customer' THEN 1 ELSE 0 END, full_name LIMIT ? OFFSET ?`,
      ...params,
      query.pageSize,
      offsetFor(query.page, query.pageSize),
    );
    const total = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM users WHERE ${filter}`, ...params)?.n ?? 0;
    return { items: rows.map(toDto), page: query.page, pageSize: query.pageSize, total };
  }

  /**
   * Changes a user's role or status. Administrators cannot change their own
   * account (preventing accidental lock-out), the last active operations
   * admin cannot be demoted or disabled, and disabling revokes sessions.
   */
  update(actorId: string, id: string, patch: { role?: Role | undefined; status?: 'active' | 'disabled' | undefined }): AdminUserDto {
    if (actorId === id) throw new DomainError('FORBIDDEN', 'you cannot change your own role or status');
    return withTransaction(this.db, () => {
      const current = one<UserRow>(this.db, 'SELECT id, email, full_name, role, status, created_at FROM users WHERE id = ?', id);
      if (!current) throw new DomainError('NOT_FOUND', 'user not found');
      const role = patch.role ?? current.role;
      const status = patch.status ?? current.status;
      const losesAdmin = current.role === 'ops_admin' && current.status === 'active' && (role !== 'ops_admin' || status !== 'active');
      if (losesAdmin) {
        const admins = one<{ n: number }>(this.db, "SELECT COUNT(*) AS n FROM users WHERE role = 'ops_admin' AND status = 'active'")?.n ?? 0;
        if (admins <= 1) throw new DomainError('CONFLICT', 'at least one active operations admin is required');
      }
      run(this.db, 'UPDATE users SET role = ?, status = ?, updated_at = ? WHERE id = ?', role, status, this.deps.clock.now().toISOString(), id);
      if (status === 'disabled' || role !== current.role) this.deps.sessions.revokeAllForUser(id);
      this.deps.audit.record(actorId, 'user.updated', 'user', id, { from: { role: current.role, status: current.status }, to: { role, status } });
      return toDto({ ...current, role, status });
    });
  }
}
