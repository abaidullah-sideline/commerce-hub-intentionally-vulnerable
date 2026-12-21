export type DomainErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_TRANSITION'
  | 'PAYMENT_DECLINED'
  | 'NOT_ELIGIBLE'
  | 'RATE_LIMITED';

/**
 * Error raised by business rules. The `code` is stable and is mapped to an
 * HTTP status by the API layer; `details` must never contain secrets or
 * personal data because it may be returned to the client.
 */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
