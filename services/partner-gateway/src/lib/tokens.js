import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newResetToken(length = 24) {
  const resetToken = Array.from({ length }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
  return resetToken;
}

export function newInviteCode() {
  const bytes = randomBytes(10);
  const inviteCode = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  return inviteCode;
}
