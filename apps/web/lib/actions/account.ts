'use server';

import { revalidatePath } from 'next/cache';
import { RETURN_REASONS, type ReturnReason } from '@commerce-hub/domain';
import { getApi } from '../server/api';
import { requireUser } from '../server/session';
import { failure, integer, text, type ActionState } from './state';

export async function updateProfileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireUser('/account');
  try {
    await (await getApi({ relayCookies: true })).updateProfile(text(form, 'fullName'));
    revalidatePath('/account', 'layout');
    return { ok: true, message: 'Profile saved.' };
  } catch (error) {
    return failure(error);
  }
}

export async function changePasswordAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireUser('/account');
  const next = String(form.get('newPassword') ?? '');
  if (next !== String(form.get('confirmPassword') ?? '')) return { ok: false, message: 'New passwords do not match.' };
  try {
    await (await getApi({ relayCookies: true })).changePassword(String(form.get('currentPassword') ?? ''), next);
    return { ok: true, message: 'Password changed. Other devices have been signed out.' };
  } catch (error) {
    return failure(error);
  }
}

export async function addAddressAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireUser('/account/addresses');
  try {
    await (await getApi({ relayCookies: true })).addAddress({
      label: text(form, 'label') || 'Home',
      recipientName: text(form, 'recipientName'),
      line1: text(form, 'line1'),
      line2: text(form, 'line2') || null,
      city: text(form, 'city'),
      region: text(form, 'region'),
      postalCode: text(form, 'postalCode'),
      isDefault: form.get('isDefault') === 'on',
    });
    revalidatePath('/account/addresses');
    return { ok: true, message: 'Address saved.' };
  } catch (error) {
    return failure(error);
  }
}

export async function deleteAddressAction(form: FormData): Promise<void> {
  await requireUser('/account/addresses');
  await (await getApi({ relayCookies: true })).deleteAddress(text(form, 'addressId'));
  revalidatePath('/account/addresses');
}

export async function makeDefaultAddressAction(form: FormData): Promise<void> {
  await requireUser('/account/addresses');
  await (await getApi({ relayCookies: true })).updateAddress(text(form, 'addressId'), { isDefault: true });
  revalidatePath('/account/addresses');
}

export async function cancelOrderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireUser('/account/orders');
  const number = text(form, 'orderNumber');
  try {
    await (await getApi({ relayCookies: true })).cancelMyOrder(number);
    revalidatePath(`/account/orders/${number}`);
    return { ok: true, message: 'Order cancelled.' };
  } catch (error) {
    return failure(error);
  }
}

export async function requestReturnAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireUser('/account/orders');
  const orderNumber = text(form, 'orderNumber');
  const reason = text(form, 'reason');
  const lines = form
    .getAll('orderLineId')
    .map(String)
    .map((orderLineId) => ({ orderLineId, quantity: integer(form, `quantity:${orderLineId}`) }))
    .filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
  if (lines.length === 0) return { ok: false, message: 'Choose at least one item and quantity to return.' };
  if (!(RETURN_REASONS as readonly string[]).includes(reason)) return { ok: false, message: 'Choose a reason for the return.' };
  try {
    const { return: created } = await (await getApi({ relayCookies: true })).requestReturn({
      orderNumber,
      reason: reason as ReturnReason,
      note: text(form, 'note') || null,
      lines,
    });
    revalidatePath(`/account/orders/${orderNumber}`);
    revalidatePath('/account/returns');
    return { ok: true, message: `Return ${created.number} requested. We will email you once it is reviewed.` };
  } catch (error) {
    return failure(error);
  }
}

export async function cancelReturnAction(form: FormData): Promise<void> {
  await requireUser('/account/returns');
  await (await getApi({ relayCookies: true })).cancelMyReturn(text(form, 'returnNumber'));
  revalidatePath('/account/returns');
}

export async function markNotificationReadAction(form: FormData): Promise<void> {
  await requireUser('/account/notifications');
  await (await getApi({ relayCookies: true })).markNotificationRead(text(form, 'notificationId'));
  revalidatePath('/account', 'layout');
}
