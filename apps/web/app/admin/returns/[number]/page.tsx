import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Money, Status } from '@/components/ui';
import { decideReturnAction, receiveReturnAction } from '@/lib/actions/admin';
import { date, humanize } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { orNotFound } from '@/lib/server/not-found';
import { can, requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Return' };

export default async function AdminReturnPage({ params }: { params: Promise<{ number: string }> }) {
  const user = await requirePermission('returns:decide');
  const { number } = await params;
  const { return: ret } = await orNotFound((await getApi()).adminReturn(number));
  return (
    <>
      <p className="breadcrumbs">
        <Link href="/admin/returns">Returns</Link> / {ret.number}
      </p>
      <div className="spread">
        <h1>Return {ret.number}</h1>
        <Status value={ret.status} />
      </div>
      <p className="muted">
        Order{' '}
        {can(user, 'orders:read_all') ? <Link href={`/admin/orders/${ret.orderNumber}`}>{ret.orderNumber}</Link> : ret.orderNumber} · {ret.customer?.fullName} ·
        requested {date(ret.createdAt, true)}
      </p>
      <section className="card">
        <p>
          <strong>Reason:</strong> {humanize(ret.reason)}
        </p>
        {ret.customerNote && (
          <p>
            <strong>Customer note:</strong> {ret.customerNote}
          </p>
        )}
        {ret.decisionNote && (
          <p>
            <strong>Decision note:</strong> {ret.decisionNote}
          </p>
        )}
        <table>
          <tbody>
            {ret.lines.map((l) => (
              <tr key={l.id}>
                <td>
                  <code>{l.sku}</code> {l.productName}
                </td>
                <td className="num">× {l.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {ret.status === 'refunded' ? 'Refunded' : 'Estimated refund'}: <Money minor={ret.status === 'refunded' ? ret.refundMinor : ret.estimatedRefundMinor} />
        </p>
      </section>
      {ret.status === 'requested' && (
        <section className="card">
          <h2>Decision</h2>
          <ActionForm action={decideReturnAction} submitLabel="Record decision">
            <input type="hidden" name="returnNumber" value={ret.number} />
            <label className="check">
              <input type="radio" name="decision" value="approve" defaultChecked /> Approve
            </label>
            <label className="check">
              <input type="radio" name="decision" value="reject" /> Reject
            </label>
            <div className="field">
              <label htmlFor="note">Note to customer</label>
              <input id="note" name="note" maxLength={500} />
            </div>
          </ActionForm>
        </section>
      )}
      {ret.status === 'approved' && can(user, 'returns:receive') && (
        <section className="card">
          <h2>Receive items and refund</h2>
          <ActionForm action={receiveReturnAction} submitLabel="Receive and refund">
            <input type="hidden" name="returnNumber" value={ret.number} />
            {ret.lines.map((l) => (
              <label key={l.id} className="check">
                <input type="hidden" name="returnLineId" value={l.id} />
                <input type="checkbox" name={`restock:${l.id}`} defaultChecked /> Restock {l.quantity} × {l.sku}
              </label>
            ))}
          </ActionForm>
        </section>
      )}
    </>
  );
}
