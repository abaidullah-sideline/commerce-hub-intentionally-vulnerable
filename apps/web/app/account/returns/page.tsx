import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, Money, Status } from '@/components/ui';
import { cancelReturnAction } from '@/lib/actions/account';
import { date, humanize } from '@/lib/format';
import { getApi } from '@/lib/server/api';

export const metadata: Metadata = { title: 'Your returns' };

export default async function ReturnsPage() {
  const { items } = await (await getApi()).myReturns();
  return (
    <>
      <h1>Your returns</h1>
      {items.length === 0 && <EmptyState title="No returns" />}
      {items.map((r) => (
        <section key={r.id} className="card">
          <div className="spread">
            <h3>
              {r.number} · order <Link href={`/account/orders/${r.orderNumber}`}>{r.orderNumber}</Link>
            </h3>
            <Status value={r.status} />
          </div>
          <p className="muted small">
            Requested {date(r.createdAt)} · {humanize(r.reason)}
          </p>
          <ul>
            {r.lines.map((l) => (
              <li key={l.id}>
                {l.quantity} × {l.productName} <span className="muted small">({l.sku})</span>
              </li>
            ))}
          </ul>
          <p>
            {r.status === 'refunded' ? 'Refunded' : 'Estimated refund'}: <Money minor={r.status === 'refunded' ? r.refundMinor : r.estimatedRefundMinor} />
          </p>
          {r.decisionNote && <p className="small">Note from our team: {r.decisionNote}</p>}
          {r.status === 'requested' && (
            <form action={cancelReturnAction}>
              <input type="hidden" name="returnNumber" value={r.number} />
              <button type="submit" className="link">
                Withdraw request
              </button>
            </form>
          )}
        </section>
      ))}
    </>
  );
}
