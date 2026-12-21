'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  ADJUSTMENT_REASONS,
  ORDER_STATUSES,
  PRODUCT_STATUSES,
  PROMOTION_KINDS,
  ROLES,
  type AdjustmentReason,
  type OrderStatus,
  type ProductStatus,
  type PromotionKind,
  type Role,
} from '@commerce-hub/domain';
import { getApi } from '../server/api';
import { requirePermission } from '../server/session';
import { failure, integer, minorUnits, text, type ActionState } from './state';

/*
 * Back-office actions. Each one re-checks the caller's permission on the
 * server before calling the API, which enforces the same rule again.
 */

const oneOf = <T extends string>(values: readonly T[], value: string): T | null => ((values as readonly string[]).includes(value) ? (value as T) : null);

export async function createProductAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('catalog:write');
  let id: string;
  try {
    const { product } = await (await getApi({ relayCookies: true })).createProduct({
      name: text(form, 'name'),
      description: text(form, 'description'),
      categoryId: text(form, 'categoryId'),
      brand: text(form, 'brand'),
      status: oneOf(PRODUCT_STATUSES, text(form, 'status')) ?? 'draft',
      isFinalSale: form.get('isFinalSale') === 'on',
      variants: [
        {
          sku: text(form, 'sku'),
          title: text(form, 'variantTitle') || 'Default',
          options: {},
          priceMinor: minorUnits(form, 'price'),
          compareAtMinor: text(form, 'compareAt') ? minorUnits(form, 'compareAt') : null,
          weightGrams: integer(form, 'weightGrams') || 0,
          status: 'active',
        },
      ],
    });
    id = product.id;
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/admin/products');
  redirect(`/admin/products/${id}?created=1`);
}

export async function updateProductAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('catalog:write');
  const id = text(form, 'productId');
  try {
    await (await getApi({ relayCookies: true })).updateProduct(id, {
      name: text(form, 'name'),
      description: text(form, 'description'),
      brand: text(form, 'brand'),
      categoryId: text(form, 'categoryId'),
      status: (oneOf(PRODUCT_STATUSES, text(form, 'status')) ?? undefined) as ProductStatus | undefined,
      isFinalSale: form.get('isFinalSale') === 'on',
    });
    revalidatePath(`/admin/products/${id}`);
    return { ok: true, message: 'Product saved.' };
  } catch (error) {
    return failure(error);
  }
}

export async function updateVariantAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('catalog:write');
  try {
    await (await getApi({ relayCookies: true })).updateVariant(text(form, 'variantId'), {
      title: text(form, 'title'),
      priceMinor: minorUnits(form, 'price'),
      compareAtMinor: text(form, 'compareAt') ? minorUnits(form, 'compareAt') : null,
      status: text(form, 'status') === 'inactive' ? 'inactive' : 'active',
    });
    revalidatePath(`/admin/products/${text(form, 'productId')}`);
    return { ok: true, message: 'Variant saved.' };
  } catch (error) {
    return failure(error);
  }
}

export async function addVariantAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('catalog:write');
  const productId = text(form, 'productId');
  try {
    await (await getApi({ relayCookies: true })).addVariant(productId, {
      sku: text(form, 'sku'),
      title: text(form, 'title'),
      options: {},
      priceMinor: minorUnits(form, 'price'),
      compareAtMinor: null,
      weightGrams: 0,
      status: 'active',
    });
    revalidatePath(`/admin/products/${productId}`);
    return { ok: true, message: 'Variant added.' };
  } catch (error) {
    return failure(error);
  }
}

export async function adjustInventoryAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('inventory:write');
  const reason = oneOf(ADJUSTMENT_REASONS, text(form, 'reason'));
  if (!reason) return { ok: false, message: 'Choose a reason.' };
  try {
    const { row } = await (await getApi({ relayCookies: true })).adjustInventory({
      variantId: text(form, 'variantId'),
      warehouseId: text(form, 'warehouseId'),
      delta: integer(form, 'delta'),
      reason: reason as AdjustmentReason,
      note: text(form, 'note') || null,
    });
    revalidatePath('/admin/inventory');
    return { ok: true, message: `${row.sku} @ ${row.warehouseCode}: on hand now ${row.onHand}.` };
  } catch (error) {
    return failure(error);
  }
}

export async function transitionOrderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('orders:manage');
  const number = text(form, 'orderNumber');
  const to = oneOf(ORDER_STATUSES, text(form, 'to'));
  if (!to) return { ok: false, message: 'Unknown status.' };
  try {
    await (await getApi({ relayCookies: true })).transitionOrder(number, { to: to as OrderStatus, note: text(form, 'note') || null });
    revalidatePath(`/admin/orders/${number}`);
    return { ok: true, message: `Order moved to ${to.replace('_', ' ')}.` };
  } catch (error) {
    return failure(error);
  }
}

export async function decideReturnAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('returns:decide');
  const number = text(form, 'returnNumber');
  const decision = text(form, 'decision') === 'approve' ? 'approve' : 'reject';
  try {
    await (await getApi({ relayCookies: true })).decideReturn(number, { decision, note: text(form, 'note') || null });
    revalidatePath(`/admin/returns/${number}`);
    return { ok: true, message: decision === 'approve' ? 'Return approved.' : 'Return rejected.' };
  } catch (error) {
    return failure(error);
  }
}

export async function receiveReturnAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('returns:receive');
  const number = text(form, 'returnNumber');
  const lines = form.getAll('returnLineId').map((id) => ({ returnLineId: String(id), restock: form.get(`restock:${String(id)}`) === 'on' }));
  try {
    const { return: updated } = await (await getApi({ relayCookies: true })).receiveReturn(number, { lines });
    revalidatePath(`/admin/returns/${number}`);
    return { ok: true, message: `Received and refunded ${(updated.refundMinor / 100).toFixed(2)}.` };
  } catch (error) {
    return failure(error);
  }
}

export async function createPromotionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('pricing:write');
  const kind = oneOf(PROMOTION_KINDS, text(form, 'kind'));
  if (!kind) return { ok: false, message: 'Choose a promotion type.' };
  const rawValue = text(form, 'value');
  const value = kind === 'percent_off' ? Math.round(Number(rawValue) * 100) : kind === 'amount_off' ? minorUnits(form, 'value') : 0;
  const toIso = (d: string) => (d ? new Date(`${d}T00:00:00.000Z`).toISOString() : null);
  try {
    await (await getApi({ relayCookies: true })).createPromotion({
      code: text(form, 'code') || null,
      name: text(form, 'name'),
      kind: kind as PromotionKind,
      value,
      minSubtotalMinor: text(form, 'minSubtotal') ? minorUnits(form, 'minSubtotal') : 0,
      stackable: form.get('stackable') === 'on',
      startsAt: toIso(text(form, 'startsAt')) ?? new Date().toISOString(),
      endsAt: toIso(text(form, 'endsAt')),
      usageLimit: text(form, 'usageLimit') ? integer(form, 'usageLimit') : null,
    });
    revalidatePath('/admin/promotions');
    return { ok: true, message: 'Promotion created.' };
  } catch (error) {
    return failure(error);
  }
}

export async function togglePromotionAction(form: FormData): Promise<void> {
  await requirePermission('pricing:write');
  await (await getApi({ relayCookies: true })).updatePromotion(text(form, 'promotionId'), { active: text(form, 'active') === 'true' });
  revalidatePath('/admin/promotions');
}

export async function updateUserAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requirePermission('users:manage');
  const role = oneOf(ROLES, text(form, 'role'));
  const status = text(form, 'status') === 'disabled' ? 'disabled' : 'active';
  try {
    await (await getApi({ relayCookies: true })).updateUser(text(form, 'userId'), { ...(role ? { role: role as Role } : {}), status });
    revalidatePath('/admin/users');
    return { ok: true, message: 'User updated.' };
  } catch (error) {
    return failure(error);
  }
}
