import { HttpError } from '../middleware/errors.js';

export class SsoService {
  constructor({ config, db }) {
    this.config = config;
    this.db = db;
  }

  authorizeUrl(state) {
    const url = new URL('/oauth2/authorize', this.config.sso.issuer);
    url.searchParams.set('client_id', this.config.sso.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email');
    url.searchParams.set('state', state);
    return url.toString();
  }

  async exchange(code) {
    const response = await fetch(new URL('/oauth2/token', this.config.sso.issuer), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: this.config.sso.clientId,
        client_secret: this.config.sso.clientSecret,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new HttpError(401, 'sign-in failed', 'SSO_FAILED');
    const { email } = await response.json();
    const user = await this.db.users.findOne({ email: String(email).toLowerCase(), status: 'active' });
    if (!user) throw new HttpError(403, 'no portal access for this account', 'SSO_NO_ACCESS');
    return user;
  }
}
