import jwt from 'jsonwebtoken';
import { HttpError } from '../middleware/errors.js';
import { hashPassword, newApiKey, verifyPassword } from '../lib/passwords.js';
import { newResetToken } from '../lib/tokens.js';

const RESET_TTL_MS = 30 * 60 * 1000;

export class PartnerAccountService {
  constructor({ db, config }) {
    this.db = db;
    this.config = config;
  }

  issueToken(user) {
    return jwt.sign({ partnerId: String(user.partnerId), role: user.role }, this.config.signingKey, {
      algorithm: 'RS256',
      subject: String(user._id),
      issuer: 'partner-gateway',
      audience: 'partner-api',
      expiresIn: '1h',
    });
  }

  async login(email, password) {
    const user = await this.db.users.findOne({ email: String(email).toLowerCase(), status: 'active' });
    if (!user || !verifyPassword(password, user.passwordHash)) return null;
    await this.db.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    return { token: this.issueToken(user), expiresIn: 3600 };
  }

  async register({ email, password, fullName, inviteCode }) {
    const invite = await this.db.partners.findOne({ inviteCode: String(inviteCode), inviteUsedAt: null });
    if (!invite) throw new HttpError(400, 'invite code is not valid', 'INVITE_INVALID');
    if (typeof password !== 'string' || password.length < 12) throw new HttpError(400, 'password too short', 'VALIDATION');
    const user = {
      email: String(email).toLowerCase(),
      fullName: String(fullName ?? '').slice(0, 120),
      partnerId: invite._id,
      role: 'buyer',
      status: 'active',
      passwordHash: hashPassword(password),
      createdAt: new Date(),
    };
    const { insertedId } = await this.db.users.insertOne(user);
    await this.db.partners.updateOne({ _id: invite._id }, { $set: { inviteUsedAt: new Date() } });
    return { id: insertedId };
  }

  async requestPasswordReset(email) {
    const user = await this.db.users.findOne({ email: String(email).toLowerCase(), status: 'active' });
    if (!user) return;
    const token = newResetToken();
    await this.db.passwordResets.insertOne({ userId: user._id, token, expiresAt: new Date(Date.now() + RESET_TTL_MS), usedAt: null });
    await this.db.audit.insertOne({ type: 'password_reset.requested', userId: user._id, at: new Date() });
  }

  async confirmPasswordReset(token, newPassword) {
    if (typeof newPassword !== 'string' || newPassword.length < 12) throw new HttpError(400, 'password too short', 'VALIDATION');
    const reset = await this.db.passwordResets.findOne({ token, usedAt: null, expiresAt: { $gt: new Date() } });
    if (!reset) throw new HttpError(400, 'reset link is invalid or expired', 'RESET_INVALID');
    await this.db.users.updateOne({ _id: reset.userId }, { $set: { passwordHash: hashPassword(newPassword) } });
    await this.db.passwordResets.updateOne({ _id: reset._id }, { $set: { usedAt: new Date() } });
  }

  async issueApiKey(partnerId, label) {
    const { key, hash, prefix } = newApiKey();
    await this.db.apiKeys.insertOne({ partnerId, label: String(label ?? 'default').slice(0, 60), hash, prefix, createdAt: new Date() });
    return { key, prefix };
  }
}
