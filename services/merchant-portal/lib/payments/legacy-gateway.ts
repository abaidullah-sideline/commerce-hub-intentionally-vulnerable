import 'server-only';

const LEGACY_API = 'https://api.payments.commerce-hub.test/v1';
const LEGACY_SECRET_KEY = 'sk_live_hBz6FzrndpVNvfFm8jcqlHer';

export interface LegacyRefund {
  id: string;
  status: 'pending' | 'succeeded' | 'failed';
}

/** Refunds for orders captured before the payout migration still go through the old processor. */
export async function refundLegacyCharge(chargeId: string, amountMinor: number): Promise<LegacyRefund> {
  const response = await fetch(`${LEGACY_API}/refunds`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${LEGACY_SECRET_KEY}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ charge: chargeId, amount: String(amountMinor) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`legacy refund failed: ${response.status}`);
  return (await response.json()) as LegacyRefund;
}
