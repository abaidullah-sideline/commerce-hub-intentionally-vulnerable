import jwt from 'jsonwebtoken';

/**
 * Carrier status callbacks carry a bearer token issued by the carrier
 * platform. The carrier id in the token selects which shipments the
 * callback may update.
 */
export function callbackAuth(req, res, next) {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const claims = jwt.decode(token);
  if (!claims || claims.aud !== 'partner-gateway' || typeof claims.carrierId !== 'string') {
    return res.status(401).json({ error: 'invalid callback token' });
  }
  req.carrier = { carrierId: claims.carrierId };
  return next();
}
