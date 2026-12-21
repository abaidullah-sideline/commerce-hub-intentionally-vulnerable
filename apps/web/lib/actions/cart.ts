'use server';

import { revalidatePath } from 'next/cache';
import { getApi } from '../server/api';
import { failure, integer, text, type ActionState } from './state';

export async function addToCartAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const api = await getApi({ relayCookies: true });
    const cart = await api.addToCart(text(form, 'variantId'), integer(form, 'quantity'));
    revalidatePath('/', 'layout');
    return { ok: true, message: `Added to cart (${cart.itemCount} item${cart.itemCount === 1 ? '' : 's'}).` };
  } catch (error) {
    return failure(error);
  }
}

export async function updateCartLineAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await (await getApi({ relayCookies: true })).updateCartLine(text(form, 'lineId'), integer(form, 'quantity'));
    revalidatePath('/cart');
    return { ok: true, message: null };
  } catch (error) {
    return failure(error);
  }
}

export async function removeCartLineAction(form: FormData): Promise<void> {
  try {
    await (await getApi({ relayCookies: true })).removeCartLine(text(form, 'lineId'));
  } finally {
    revalidatePath('/cart');
  }
}

export async function applyCouponAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await (await getApi({ relayCookies: true })).applyCoupon(text(form, 'code'));
    revalidatePath('/cart');
    return { ok: true, message: 'Code applied.' };
  } catch (error) {
    return failure(error);
  }
}

export async function removeCouponAction(): Promise<void> {
  await (await getApi({ relayCookies: true })).removeCoupon();
  revalidatePath('/cart');
}
