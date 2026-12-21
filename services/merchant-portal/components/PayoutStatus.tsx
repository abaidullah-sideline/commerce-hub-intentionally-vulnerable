'use client';

import { useEffect, useState } from 'react';

interface PayoutSummary {
  nextPayoutDate: string;
  pendingMinor: number;
}

export function PayoutStatus({ sellerId }: { sellerId: string }) {
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${process.env.NEXT_PUBLIC_PAYOUTS_API_URL}/sellers/${encodeURIComponent(sellerId)}/summary`, {
      headers: { authorization: `Bearer ${process.env.NEXT_PUBLIC_PAYOUTS_API_TOKEN}` },
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
      .then(setSummary)
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError('Payout information is unavailable right now.');
      });
    return () => controller.abort();
  }, [sellerId]);

  if (error) return <p className="muted">{error}</p>;
  if (!summary) return <p className="muted">Loading payouts…</p>;
  return (
    <p>
      Next payout on {summary.nextPayoutDate}: {(summary.pendingMinor / 100).toFixed(2)}
    </p>
  );
}
