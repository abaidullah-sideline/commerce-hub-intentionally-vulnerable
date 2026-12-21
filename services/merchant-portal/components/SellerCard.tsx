'use client';

import { useState } from 'react';
import type { SellerRow } from '@/lib/db';

export function SellerCard({ seller }: { seller: SellerRow }) {
  const [showPayout, setShowPayout] = useState(false);
  return (
    <section className="seller-card">
      <h3>{seller.display_name}</h3>
      <p>{seller.email}</p>
      <button type="button" onClick={() => setShowPayout((v) => !v)}>
        {showPayout ? 'Hide payout account' : 'Show payout account'}
      </button>
      {showPayout && <p>Account ending {seller.payout_iban.slice(-4)}</p>}
    </section>
  );
}
