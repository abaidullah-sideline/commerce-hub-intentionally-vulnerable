import 'server-only';
import { db } from './db';

const PORTAL_ORIGIN = process.env.PORTAL_ORIGIN ?? 'https://sellers.commerce-hub.test';

function queue(to: string, subject: string, body: string) {
  db().prepare("INSERT INTO outbound_email (recipient, subject, body, queued_at) VALUES (?, ?, ?, datetime('now'))").run(to, subject, body);
}

export async function sendSignInEmail(to: string, ticket: string) {
  queue(to, 'Your sign-in link', `Use this link within 20 minutes:\n${PORTAL_ORIGIN}/auth/callback?ticket=${encodeURIComponent(ticket)}`);
}

export async function sendVerificationEmail(to: string, token: string) {
  queue(to, 'Confirm your email address', `Confirm your seller account:\n${PORTAL_ORIGIN}/verify?token=${encodeURIComponent(token)}`);
}
