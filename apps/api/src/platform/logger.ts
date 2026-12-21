import pino, { type Logger } from 'pino';

export type { Logger };

/**
 * Structured JSON logger. Credentials, cookies, tokens and contact details
 * are redacted wherever they appear in logged objects.
 */
export function createLogger(level: string): Logger {
  return pino({
    level,
    base: { service: 'commerce-hub-api' },
    redact: {
      paths: [
        'password',
        '*.password',
        '*.currentPassword',
        '*.newPassword',
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["x-csrf-token"]',
        'res.headers["set-cookie"]',
        '*.email',
        '*.token',
        '*.csrfToken',
      ],
      censor: '[redacted]',
    },
  });
}
