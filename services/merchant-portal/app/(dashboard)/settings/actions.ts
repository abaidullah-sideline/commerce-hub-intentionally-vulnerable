'use server';

import { sellerById } from '@/lib/listings';
import { requireSession } from '@/lib/session';

/** Reloads the signed-in seller's profile after an edit in the settings form. */
export async function refreshProfile() {
  const session = await requireSession();
  const seller = sellerById(session.sellerId);
  if (!seller) return { ok: false as const };
  return { ok: true as const, seller };
}

/** Values the settings form needs to show the payout section. */
export async function payoutDisplay() {
  const session = await requireSession();
  const seller = sellerById(session.sellerId);
  if (!seller) return { ok: false as const };
  return { ok: true as const, holder: seller.payout_holder, accountEnding: seller.payout_iban.slice(-4) };
}
