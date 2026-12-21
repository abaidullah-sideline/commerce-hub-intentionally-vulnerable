import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, newId, verifyPassword, withTransaction } from '@commerce-hub/db';
import { assertPasswordPolicy, DomainError } from '@commerce-hub/domain';
import type { AddressDto, AddressInput, addressUpdate } from '@commerce-hub/contracts';
import type { z } from 'zod';
import type { AppConfig } from '../../config.ts';
import type { Clock } from '../../platform/clock.ts';
import { all, bool, one, run } from '../../platform/sql.ts';

export const MAX_ADDRESSES = 10;

interface AddressRow {
  id: string;
  label: string;
  recipient_name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  is_default: number;
}

const toDto = (r: AddressRow): AddressDto => ({
  id: r.id,
  label: r.label,
  recipientName: r.recipient_name,
  line1: r.line1,
  line2: r.line2,
  city: r.city,
  region: r.region,
  postalCode: r.postal_code,
  country: r.country,
  isDefault: bool(r.is_default),
});

export class AccountService {
  private readonly db: DatabaseSync;
  private readonly config: AppConfig;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, config: AppConfig, clock: Clock) {
    this.db = db;
    this.config = config;
    this.clock = clock;
  }

  updateProfile(userId: string, fullName: string): void {
    run(this.db, 'UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?', fullName, this.clock.now().toISOString(), userId);
  }

  /** Verifies the current password before setting a new one. The caller revokes other sessions. */
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = one<{ email: string; password_hash: string | null }>(this.db, 'SELECT email, password_hash FROM users WHERE id = ?', userId);
    if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
      throw new DomainError('VALIDATION', 'current password is incorrect');
    }
    if (currentPassword === newPassword) throw new DomainError('VALIDATION', 'choose a password you have not used here before');
    assertPasswordPolicy(newPassword, user.email);
    const hash = await hashPassword(newPassword, this.config.passwordHashParams);
    run(this.db, 'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hash, this.clock.now().toISOString(), userId);
  }

  addresses(userId: string): AddressDto[] {
    return all<AddressRow>(this.db, 'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at', userId).map(toDto);
  }

  /** Lookup scoped to the owner, used by checkout to resolve a saved address. */
  address(userId: string, addressId: string): AddressDto {
    const row = one<AddressRow>(this.db, 'SELECT * FROM addresses WHERE id = ? AND user_id = ?', addressId, userId);
    if (!row) throw new DomainError('NOT_FOUND', 'address not found');
    return toDto(row);
  }

  addAddress(userId: string, input: AddressInput): AddressDto {
    return withTransaction(this.db, () => {
      const count = one<{ n: number }>(this.db, 'SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?', userId)?.n ?? 0;
      if (count >= MAX_ADDRESSES) throw new DomainError('VALIDATION', `you can save at most ${MAX_ADDRESSES} addresses`);
      const makeDefault = input.isDefault || count === 0;
      if (makeDefault) run(this.db, 'UPDATE addresses SET is_default = 0 WHERE user_id = ?', userId);
      const id = newId('adr');
      run(
        this.db,
        `INSERT INTO addresses (id, user_id, label, recipient_name, line1, line2, city, region, postal_code, country, is_default, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        userId,
        input.label,
        input.recipientName,
        input.line1,
        input.line2 ?? null,
        input.city,
        input.region,
        input.postalCode,
        input.country,
        makeDefault ? 1 : 0,
        this.clock.now().toISOString(),
      );
      return this.address(userId, id);
    });
  }

  updateAddress(userId: string, addressId: string, patch: z.output<typeof addressUpdate>): AddressDto {
    return withTransaction(this.db, () => {
      const current = this.address(userId, addressId);
      const next = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as AddressDto;
      if (patch.isDefault) run(this.db, 'UPDATE addresses SET is_default = 0 WHERE user_id = ?', userId);
      run(
        this.db,
        `UPDATE addresses SET label = ?, recipient_name = ?, line1 = ?, line2 = ?, city = ?, region = ?, postal_code = ?, country = ?, is_default = ?
          WHERE id = ? AND user_id = ?`,
        next.label,
        next.recipientName,
        next.line1,
        next.line2,
        next.city,
        next.region,
        next.postalCode,
        next.country,
        next.isDefault || current.isDefault ? 1 : 0,
        addressId,
        userId,
      );
      return this.address(userId, addressId);
    });
  }

  deleteAddress(userId: string, addressId: string): void {
    withTransaction(this.db, () => {
      const current = this.address(userId, addressId);
      run(this.db, 'DELETE FROM addresses WHERE id = ? AND user_id = ?', addressId, userId);
      if (current.isDefault) {
        run(
          this.db,
          `UPDATE addresses SET is_default = 1 WHERE id = (SELECT id FROM addresses WHERE user_id = ? ORDER BY created_at LIMIT 1)`,
          userId,
        );
      }
    });
  }
}
