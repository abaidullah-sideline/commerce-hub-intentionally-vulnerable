import type { NextFunction, Request, Response } from 'express';
import { isDomainError, type DomainErrorCode } from '@commerce-hub/domain';
import type { Logger } from './logger.ts';

const STATUS_BY_CODE: Record<DomainErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INSUFFICIENT_STOCK: 409,
  INVALID_TRANSITION: 409,
  NOT_ELIGIBLE: 422,
  RATE_LIMITED: 429,
};

export function statusForCode(code: DomainErrorCode): number {
  return STATUS_BY_CODE[code];
}

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found', requestId: req.requestId } });
}

/**
 * Central error handler. Domain errors carry safe, client-facing messages.
 * Anything unexpected is logged with the request id and reported to the
 * client generically, so stack traces and internals never leave the server.
 */
export function errorHandler(logger: Logger) {
  return (error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const requestId = req.requestId;
    if (isDomainError(error)) {
      const status = statusForCode(error.code);
      if (status >= 500) logger.error({ err: error, requestId }, 'domain error');
      res.status(status).json({ error: { code: error.code, message: error.message, details: error.details, requestId } });
      return;
    }
    const parserError = error as BodyParserError;
    if (parserError?.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'malformed JSON body', requestId } });
      return;
    }
    if (parserError?.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'VALIDATION', message: 'request body too large', requestId } });
      return;
    }
    logger.error({ err: error, requestId, method: req.method, path: req.path }, 'unhandled error');
    res.status(500).json({ error: { code: 'INTERNAL', message: 'an unexpected error occurred', requestId } });
  };
}
