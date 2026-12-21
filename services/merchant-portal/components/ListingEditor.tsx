'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { deleteListing, saveListing } from '@/app/(dashboard)/listings/actions';
import type { ListingRow } from '@/lib/db';

export function ListingEditor({ listing }: { listing: ListingRow }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();

  async function save(form: FormData) {
    const result = await saveListing(listing.id, form);
    setMessage(result.ok ? 'Saved.' : result.message);
  }

  function remove() {
    if (!window.confirm('Delete this listing? This cannot be undone.')) return;
    startDelete(async () => {
      const result = await deleteListing(listing.id);
      if (result.ok) router.push('/listings');
      else setMessage(result.message);
    });
  }

  return (
    <form action={save} className="listing-editor">
      <label>
        Title
        <input name="title" defaultValue={listing.title} maxLength={140} required />
      </label>
      <label>
        Price
        <input name="price" type="number" step="0.01" min="0.01" defaultValue={(listing.price_minor / 100).toFixed(2)} required />
      </label>
      <label>
        Description (Markdown)
        <textarea name="description" defaultValue={listing.description_md} rows={10} />
      </label>
      <button type="submit">Save</button>
      <button type="button" onClick={remove} disabled={deleting}>
        Delete listing
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
