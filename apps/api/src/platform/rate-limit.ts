import type { NextFunction, Request, Response } from 'express';
import { DomainError } from '@commerce-hub/domain';
import type { Clock } from './clock.ts';

interface Window {
  count: number;
  resetAt: number;
}

/**
 * In-memory fixed-window rate limiter. Adequate for the single-process
 * local deployment; a shared store would be needed for multiple instances.
 */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly clock: Clock;

  constructor(limit: number, windowMs: number, clock: Clock) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.clock = clock;
  }

  /** Records a hit and returns the seconds to wait if the key is over its limit. */
  hit(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = this.clock.now().getTime();
    if (this.windows.size > 10_000) this.prune(now);
    const current = this.windows.get(key);
    if (!current || current.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    current.count += 1;
    const retryAfterSeconds = Math.ceil((current.resetAt - now) / 1000);
    return { allowed: current.count <= this.limit, retryAfterSeconds };
  }

  reset(key: string): void {
    this.windows.delete(key);
  }

  private prune(now: number): void {
    for (const [key, w] of this.windows) if (w.resetAt <= now) this.windows.delete(key);
  }

  middleware(keyFor: (req: Request) => string) {
    return (req: Request, res: Response, next: NextFunction) => {
      const { allowed, retryAfterSeconds } = this.hit(keyFor(req));
      if (!allowed) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
        return next(new DomainError('RATE_LIMITED', 'too many requests, please try again later'));
      }
      next();
    };
  }
}

export const clientIp = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';
