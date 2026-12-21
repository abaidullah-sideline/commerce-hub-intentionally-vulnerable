import type { DatabaseSync } from 'node:sqlite';
import { newId } from '@commerce-hub/db';
import type { Clock } from '../platform/clock.ts';
import { run } from '../platform/sql.ts';

/** Append-only record of privileged changes made from the admin console. */
export class AuditLog {
  private readonly db: DatabaseSync;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, clock: Clock) {
    this.db = db;
    this.clock = clock;
  }

  record(actorUserId: string | null, action: string, entityType: string, entityId: string, details: Record<string, unknown> = {}): void {
    run(
      this.db,
      `INSERT INTO audit_log (id, actor_user_id, action, entity_type, entity_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      newId('aud'),
      actorUserId,
      action,
      entityType,
      entityId,
      JSON.stringify(details),
      this.clock.now().toISOString(),
    );
  }
}
