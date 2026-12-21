'use client';

import { useActionState, useState } from 'react';
import type { VariantDto } from '@commerce-hub/contracts';
import { formatMoney, MAX_LINE_QUANTITY } from '@commerce-hub/domain';
import { addToCartAction } from '@/lib/actions/cart';
import type { ActionState } from '@/lib/actions/state';
import { FormMessage, SubmitButton } from './ActionForm';

const initial: ActionState = { ok: false, message: null };

export function AddToCartForm({ variants }: { variants: VariantDto[] }) {
  const [state, action] = useActionState(addToCartAction, initial);
  const firstAvailable = variants.find((v) => v.available > 0) ?? variants[0];
  const [variantId, setVariantId] = useState(firstAvailable?.id ?? '');
  const selected = variants.find((v) => v.id === variantId);
  const maxQuantity = Math.min(MAX_LINE_QUANTITY, selected?.available ?? 0);

  if (!selected) return <p className="muted">This product is currently unavailable.</p>;
  return (
    <form action={action}>
      <p style={{ fontSize: '1.4rem', fontWeight: 700 }}>
        {formatMoney(selected.priceMinor)}{' '}
        {selected.compareAtMinor && <s className="muted small">{formatMoney(selected.compareAtMinor)}</s>}
      </p>
      {variants.length > 1 && (
        <div className="field">
          <label htmlFor="variant">Option</label>
          <select id="variant" name="variantId" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
            {variants.map((v) => (
              <option key={v.id} value={v.id} disabled={v.available === 0}>
                {v.title}
                {v.available === 0 ? ' — sold out' : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      {variants.length === 1 && <input type="hidden" name="variantId" value={variantId} />}
      <div className="field">
        <label htmlFor="quantity">Quantity</label>
        <input id="quantity" name="quantity" type="number" min={1} max={Math.max(1, maxQuantity)} defaultValue={1} required />
      </div>
      <p className="muted small">{selected.available > 0 ? `${selected.available} in stock · SKU ${selected.sku}` : 'Sold out'}</p>
      <FormMessage state={state} />
      {selected.available > 0 ? <SubmitButton label="Add to cart" pendingLabel="Adding…" /> : <button disabled>Sold out</button>}
    </form>
  );
}
