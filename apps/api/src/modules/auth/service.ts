import type { DatabaseSync } from 'node:sqlite';
import { dummyPasswordHash, hashPassword, needsRehash, newId, verifyPassword } from '@commerce-hub/db';
import {
  assertPasswordPolicy,
  DomainError,
  isRole,
  lockUntilAfterFailure,
  normalizeEmail,
  permissionsFor,
  type Role,
} from '@commerce-hub/domain';
import type { LoginRequest, RegisterRequest, SessionUser } from '@commerce-hub/contracts';
import type { AppConfig } from '../../config.ts';
import type { Clock } from '../../platform/clock.ts';
import type { Logger } from '../../platform/logger.ts';
import { one, run } from '../../platform/sql.ts';
import type { NotificationService } from '../notifications/service.ts';

interface UserRow {
  id: string;
  email: string;
  password_hash: string | null;
  full_name: string;
  role: string;
  status: string;
  failed_login_count: number;
  locked_until: string | null;
}

const INVALID_CREDENTIALS = 'invalid email or password';

export function toSessionUser(row: { id: string; email: string; full_name: string; role: string }): SessionUser {
  if (!isRole(row.role)) throw new DomainError('FORBIDDEN', 'account role is not recognised');
  const role: Role = row.role;
  return { id: row.id, email: row.email, fullName: row.full_name, role, permissions: [...permissionsFor(role)] };
}

export class AuthService {
  private readonly db: DatabaseSync;
  private readonly config: AppConfig;
  private readonly notifications: NotificationService;
  private readonly clock: Clock;
  private readonly logger: Logger;

  constructor(db: DatabaseSync, config: AppConfig, notifications: NotificationService, clock: Clock, logger: Logger) {
    this.db = db;
    this.config = config;
    this.notifications = notifications;
    this.clock = clock;
    this.logger = logger;
  }

  async register(input: RegisterRequest): Promise<SessionUser> {
    const email = normalizeEmail(input.email);
    assertPasswordPolicy(input.password, email);
    if (one(this.db, 'SELECT 1 AS x FROM users WHERE email = ?', email)) {
      throw new DomainError('CONFLICT', 'an account with this email already exists');
    }
    const hash = await hashPassword(input.password, this.config.passwordHashParams);
    const id = newId('usr');
    const now = this.clock.now().toISOString();
    try {
      run(
        this.db,
        `INSERT INTO users (id, email, password_hash, full_name, role, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'customer', 'active', ?, ?)`,
        id,
        email,
        hash,
        input.fullName,
        now,
        now,
      );
    } catch (error) {
      // A concurrent registration for the same email can win the race after the existence check.
      if (String((error as Error).message).includes('UNIQUE')) throw new DomainError('CONFLICT', 'an account with this email already exists');
      throw error;
    }
    this.notifications.notifyUser(id, 'welcome', { firstName: input.fullName.split(' ')[0] ?? input.fullName });
    return toSessionUser({ id, email, full_name: input.fullName, role: 'customer' });
  }

  /**
   * Verifies credentials. Every failure returns the same message, and an
   * unknown email still performs a hash computation, so responses do not
   * reveal whether an account exists. Repeated failures lock the account.
   */
  async login(input: LoginRequest): Promise<SessionUser> {
    const email = normalizeEmail(input.email);
    const user = one<UserRow>(this.db, 'SELECT * FROM users WHERE email = ?', email);
    const now = this.clock.now();

    if (!user) {
      await verifyPassword(input.password, await dummyPasswordHash());
      throw new DomainError('UNAUTHENTICATED', INVALID_CREDENTIALS);
    }
    const locked = user.locked_until !== null && new Date(user.locked_until) > now;
    const valid = await verifyPassword(input.password, user.password_hash);

    if (locked || user.status !== 'active' || !valid) {
      if (!valid && !locked) {
        const failures = user.failed_login_count + 1;
        const lockUntil = lockUntilAfterFailure(failures, now);
        run(
          this.db,
          'UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?',
          lockUntil ? 0 : failures,
          lockUntil ? lockUntil.toISOString() : user.locked_until,
          user.id,
        );
        if (lockUntil) this.logger.warn({ userId: user.id }, 'account locked after repeated failed sign-ins');
      }
      throw new DomainError('UNAUTHENTICATED', INVALID_CREDENTIALS);
    }

    run(this.db, 'UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?', user.id);
    if (user.password_hash && needsRehash(user.password_hash, this.config.passwordHashParams)) {
      const upgraded = await hashPassword(input.password, this.config.passwordHashParams);
      run(this.db, 'UPDATE users SET password_hash = ? WHERE id = ?', upgraded, user.id);
    }
    return toSessionUser(user);
  }
}
