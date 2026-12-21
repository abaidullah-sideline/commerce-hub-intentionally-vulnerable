import type { SessionUser } from '@commerce-hub/contracts';

export interface RequestSession {
  /** SHA-256 of the session token; the raw token only ever lives in the cookie. */
  idHash: string;
  csrfToken: string;
  createdAt: string;
  user: SessionUser | null;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      session: RequestSession | null;
    }
  }
}
