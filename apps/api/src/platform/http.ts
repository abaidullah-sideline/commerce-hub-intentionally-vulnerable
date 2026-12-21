import type { Request } from 'express';
import type { z } from 'zod';
import { DomainError } from '@commerce-hub/domain';

/** Validates untrusted input against a schema, raising a VALIDATION error with field-level issues. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new DomainError('VALIDATION', 'request validation failed', {
      issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  return result.data;
}

export const parseBody = <S extends z.ZodType>(schema: S, req: Request) => parse(schema, req.body ?? {});
export const parseQuery = <S extends z.ZodType>(schema: S, req: Request) => parse(schema, req.query);
export const parseParam = <S extends z.ZodType>(schema: S, req: Request, name: string) =>
  parse(schema, (req.params as Record<string, string | undefined>)[name]);

/** Returns the authenticated user id or throws; use after requireUser. */
export function currentUserId(req: Request): string {
  const id = req.session?.user?.id;
  if (!id) throw new DomainError('UNAUTHENTICATED', 'sign in required');
  return id;
}

export function offsetFor(page: number, pageSize: number): number {
  return (page - 1) * pageSize;
}
