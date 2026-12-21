'use server';

import { revalidatePath } from 'next/cache';
import { deleteListingById, listingById, updateListing } from '@/lib/listings';
import { requireSession } from '@/lib/session';

export async function saveListing(id: string, form: FormData) {
  const session = await requireSession();
  const priceMinor = Math.round(Number(form.get('price')) * 100);
  if (!Number.isFinite(priceMinor) || priceMinor <= 0) return { ok: false as const, message: 'Enter a valid price.' };
  const updated = updateListing(id, session.sellerId, {
    title: String(form.get('title') ?? '').trim().slice(0, 140),
    descriptionMd: String(form.get('description') ?? '').slice(0, 20_000),
    priceMinor,
  });
  revalidatePath(`/listings/${id}`);
  return { ok: true as const, listing: updated };
}

export async function deleteListing(id: string) {
  const listing = listingById(id);
  if (!listing) return { ok: false as const, message: 'Listing not found.' };
  deleteListingById(id);
  revalidatePath('/listings');
  return { ok: true as const };
}
