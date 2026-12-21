import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { isRole, permissionsFor, type Role } from '@commerce-hub/domain';
import type { AppConfig } from '../config.ts';
import type { RequestSession } from '../types.d.ts';
import type { Clock } from './clock.ts';
import { parseCookies, serializeCookie } from './cookies.ts';
import { one, run } from './sql.ts';

const TOUCH_INTERVAL_MS = 60_000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

interface SessionRow {
  id_hash: string;
  csrf_token: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  user_id: string | null;
  email: string | null;
  full_name: string | null;
  role: string | null;
  status: string | null;
}

/**
 * Server-side sessions stored in SQLite. The browser holds an opaque random
 * token; the database stores only its hash, so a database read does not
 * yield usable session tokens. Every visitor may hold an anonymous session
 * (for a guest cart); signing in always issues a fresh token.
 */
export class SessionManager {
  private readonly db: DatabaseSync;
  private readonly config: AppConfig;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, config: AppConfig, clock: Clock) {
    this.db = db;
    this.config = config;
    this.clock = clock;
  }

  /** Express middleware that resolves `req.session` from the session cookie. */
  middleware(): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      req.session = null;
      const token = parseCookies(req.headers.cookie).get(this.config.cookies.session);
      if (token && token.length >= 32 && token.length <= 64) {
        req.session = this.load(hashToken(token), res);
      }
      next();
    };
  }

  private load(idHash: string, res: Response): RequestSession | null {
    const row = one<SessionRow>(
      this.db,
      `SELECT s.id_hash, s.csrf_token, s.created_at, s.last_seen_at, s.expires_at, s.user_id,
              u.email, u.full_name, u.role, u.status
         FROM sessions s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.id_hash = ?`,
      idHash,
    );
    if (!row) return null;
    const now = this.clock.now();
    const idleExpired = new Date(row.last_seen_at).getTime() + this.config.sessionIdleMs <= now.getTime();
    const absoluteExpired = new Date(row.expires_at) <= now;
    const userGone = row.user_id !== null && (row.status !== 'active' || !isRole(row.role));
    if (idleExpired || absoluteExpired || userGone) {
      run(this.db, 'DELETE FROM sessions WHERE id_hash = ?', idHash);
      this.clearCookies(res);
      return null;
    }
    if (now.getTime() - new Date(row.last_seen_at).getTime() > TOUCH_INTERVAL_MS) {
      run(this.db, 'UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?', now.toISOString(), idHash);
    }
    const role = row.role as Role;
    return {
      idHash,
      csrfToken: row.csrf_token,
      createdAt: row.created_at,
      user: row.user_id
        ? {
            id: row.user_id,
            email: row.email ?? '',
            fullName: row.full_name ?? '',
            role,
            permissions: [...permissionsFor(role)],
          }
        : null,
    };
  }

  /** Returns the current session, creating an anonymous one (and its cookies) if needed. */
  ensure(req: Request, res: Response): RequestSession {
    if (req.session) return req.session;
    req.session = this.create(res, null, req.headers['user-agent']);
    return req.session;
  }

  /**
   * Starts an authenticated session for `userId`, replacing any previous
   * session to prevent fixation. Returns the hash of the replaced session so
   * callers can migrate guest state (e.g. merge the guest cart).
   */
  establish(req: Request, res: Response, userId: string): { previousIdHash: string | null; session: RequestSession } {
    const previousIdHash = req.session?.idHash ?? null;
    const session = this.create(res, userId, req.headers['user-agent']);
    req.session = this.load(session.idHash, res);
    return { previousIdHash, session: req.session ?? session };
  }

  /** Deletes the anonymous predecessor once its state has been migrated. */
  discard(idHash: string): void {
    run(this.db, 'DELETE FROM sessions WHERE id_hash = ?', idHash);
  }

  destroy(req: Request, res: Response): void {
    if (req.session) run(this.db, 'DELETE FROM sessions WHERE id_hash = ?', req.session.idHash);
    req.session = null;
    this.clearCookies(res);
  }

  /** Revokes every session of a user except, optionally, the current one (used after password change or disabling). */
  revokeAllForUser(userId: string, exceptIdHash?: string): number {
    return exceptIdHash
      ? run(this.db, 'DELETE FROM sessions WHERE user_id = ? AND id_hash != ?', userId, exceptIdHash)
      : run(this.db, 'DELETE FROM sessions WHERE user_id = ?', userId);
  }

  purgeExpired(): number {
    const now = this.clock.now();
    const idleCutoff = new Date(now.getTime() - this.config.sessionIdleMs).toISOString();
    return run(this.db, 'DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at <= ?', now.toISOString(), idleCutoff);
  }

  private create(res: Response, userId: string | null, userAgent: string | undefined): RequestSession {
    const token = newToken();
    const csrfToken = newToken();
    const idHash = hashToken(token);
    const now = this.clock.now();
    const expires = new Date(now.getTime() + this.config.sessionAbsoluteMs);
    run(
      this.db,
      `INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, last_seen_at, expires_at, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      idHash,
      userId,
      csrfToken,
      now.toISOString(),
      now.toISOString(),
      expires.toISOString(),
      (userAgent ?? '').slice(0, 200),
    );
    const maxAgeSeconds = this.config.sessionAbsoluteMs / 1000;
    const secure = this.config.cookies.secure;
    res.append('Set-Cookie', serializeCookie(this.config.cookies.session, token, { httpOnly: true, secure, sameSite: 'Lax', maxAgeSeconds }));
    // The CSRF token is readable by first-party script so it can be echoed in a header; it is bound to the session server-side.
    res.append('Set-Cookie', serializeCookie(this.config.cookies.csrf, csrfToken, { httpOnly: false, secure, sameSite: 'Lax', maxAgeSeconds }));
    return { idHash, csrfToken, createdAt: now.toISOString(), user: null };
  }

  private clearCookies(res: Response): void {
    const secure = this.config.cookies.secure;
    res.append('Set-Cookie', serializeCookie(this.config.cookies.session, '', { httpOnly: true, secure, maxAgeSeconds: 0 }));
    res.append('Set-Cookie', serializeCookie(this.config.cookies.csrf, '', { secure, maxAgeSeconds: 0 }));
  }
}
