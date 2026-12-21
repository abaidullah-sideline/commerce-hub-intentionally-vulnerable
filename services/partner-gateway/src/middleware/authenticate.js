import jwt from 'jsonwebtoken';
import { config } from '../config.js';

/** Verifies the partner's bearer token (RS256, issued by this service). */
export function authenticatePartner(req, res, next) {
  const header = req.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'missing bearer token' });
  try {
    const claims = jwt.verify(header.slice(7), config.verifyKey, {
      algorithms: ['RS256'],
      issuer: 'partner-gateway',
      audience: 'partner-api',
    });
    req.partner = { userId: claims.sub, partnerId: claims.partnerId, role: claims.role };
    return next();
  } catch {
    return res.status(401).json({ error: 'invalid token' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.partner || !roles.includes(req.partner.role)) return res.status(403).json({ error: 'forbidden' });
    return next();
  };
}

export const requireAdmin = requireRole('admin');
