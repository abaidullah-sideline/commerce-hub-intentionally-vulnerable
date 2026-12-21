'use client';

import { useState } from 'react';
import { payoutDisplay, refreshProfile } from '@/app/(dashboard)/settings/actions';

export function ProfilePanel({ initialName }: { initialName: string }) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState<string | null>(null);
  const [payout, setPayout] = useState<string | null>(null);

  async function reload() {
    const result = await refreshProfile();
    if (result.ok) {
      setName(result.seller.display_name);
      setEmail(result.seller.email);
    }
  }

  async function showPayout() {
    const result = await payoutDisplay();
    if (result.ok) setPayout(`${result.holder}, account ending ${result.accountEnding}`);
  }

  return (
    <section className="profile-panel">
      <h2>{name}</h2>
      {email && <p>{email}</p>}
      <button type="button" onClick={reload}>
        Refresh profile
      </button>
      <button type="button" onClick={showPayout}>
        Show payout account
      </button>
      {payout && <p>{payout}</p>}
    </section>
  );
}
