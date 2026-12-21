'use server';

import { redirect } from 'next/navigation';
import { ApiError, type CheckoutQuoteRequest, type PlaceOrderRequest, type QuoteDto } from '@commerce-hub/contracts';
import { getApi } from '../server/api';
import { requireUser } from '../server/session';
import { failure, type ActionState } from './state';

export type QuoteResult = { ok: true; quote: QuoteDto } | { ok: false; message: string };

export async function quoteAction(request: CheckoutQuoteRequest): Promise<QuoteResult> {
  await requireUser('/checkout');
  try {
    const { quote } = await (await getApi()).quote(request);
    return { ok: true, quote };
  } catch (error) {
    return { ok: false, message: failure(error).message ?? 'Could not calculate totals.' };
  }
}

/**
 * Places the order. The idempotency key is generated once per checkout page
 * view on the client and reused for retries, so a double submit cannot
 * create two orders.
 */
export async function placeOrderAction(request: PlaceOrderRequest, idempotencyKey: string): Promise<ActionState> {
  await requireUser('/checkout');
  let number: string;
  try {
    const { order } = await (await getApi({ relayCookies: true })).placeOrder(request, idempotencyKey);
    number = order.number;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'CONFLICT' && typeof error.details?.totalMinor === 'number') {
      return { ok: false, message: 'Prices changed since you started checking out. Please review the new total and confirm again.' };
    }
    return failure(error);
  }
  redirect(`/account/orders/${encodeURIComponent(number)}?placed=1`);
}
