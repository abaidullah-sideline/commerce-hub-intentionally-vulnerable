export const WEBHOOK_EVENTS = ['listing.updated', 'order.paid', 'payout.sent'] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const integrationSettings = {
  webhookTimeoutMs: 5_000,
  webhookSigningSecret: process.env.WEBHOOK_SIGNING_SECRET ?? 'whsec_b2fNFEppmXAUBEfbBJBOV6d2LNSWri40',
  maxRetries: 3,
};

export async function signPayload(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(integrationSettings.webhookSigningSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}
