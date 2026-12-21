import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { DomainError } from '@commerce-hub/domain';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function tokensMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Cross-site request forgery defence for state-changing requests:
 *  1. When the browser sends an Origin header it must be an allowed origin.
 *  2. Bodies must be JSON, which cross-site HTML forms cannot produce.
 *  3. When a session exists, the X-CSRF-Token header must equal the token
 *     bound to that session (synchroniser token, delivered via cookie).
 */
export function csrfProtection(allowedOrigins: readonly string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.headers.origin;
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      return next(new DomainError('FORBIDDEN', 'cross-origin request rejected'));
    }

    const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
    if (hasBody && !req.is('application/json')) {
      return next(new DomainError('VALIDATION', 'request body must be application/json'));
    }

    if (req.session) {
      const provided = req.headers['x-csrf-token'];
      if (typeof provided !== 'string' || !tokensMatch(req.session.csrfToken, provided)) {
        return next(new DomainError('FORBIDDEN', 'missing or invalid CSRF token'));
      }
    }
    next();
  };
}
