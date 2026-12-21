import type { NextFunction, Request, Response } from 'express';
import { DomainError, hasPermission, isStaff, type Permission } from '@commerce-hub/domain';

export function requireUser(req: Request, _res: Response, next: NextFunction) {
  if (!req.session?.user) return next(new DomainError('UNAUTHENTICATED', 'sign in required'));
  next();
}

export function requireStaff(req: Request, _res: Response, next: NextFunction) {
  const user = req.session?.user;
  if (!user) return next(new DomainError('UNAUTHENTICATED', 'sign in required'));
  if (!isStaff(user.role)) return next(new DomainError('FORBIDDEN', 'staff access required'));
  next();
}

/** Route guard requiring a specific permission (implies authentication). */
export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.session?.user;
    if (!user) return next(new DomainError('UNAUTHENTICATED', 'sign in required'));
    if (!hasPermission(user.role, permission)) {
      return next(new DomainError('FORBIDDEN', 'you do not have permission to perform this action'));
    }
    next();
  };
}
