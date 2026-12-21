import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { OrderTimeline } from '@/components/OrderTimeline';
import { OrderTotals } from '@/components/OrderTotals';
import { Money, Status } from '@/components/ui';
import { transitionOrderAction } from '@/lib/actions/admin';
import { date, humanize } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { orNotFound } from '@/lib/server/not-found';
import { can, requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Order' };

export default async function AdminOrderPage({ params }: { params: Promise<{ number: string }> }) {
  const user = await requirePermission('orders:read_all');
  const { number } = await params;
  const { order } = await orNotFound((await getApi()).adminOrder(number));
  return (
    <>
      <p className="breadcrumbs">
        <Link href="/admin/orders">Orders</Link> / {order.number}
      </p>
      <div className="spread">
        <h1>Order {order.number}</h1>
        <Status value={order.status} />
      </div>
      <p className="muted">
        Placed {date(order.placedAt, true)} by{' '}
        {can(user, 'customers:read') ? <Link href={`/admin/customers/${order.customer.id}`}>{order.customer.fullName}</Link> : order.customer.fullName} (
        {order.customer.email}) · {humanize(order.shippingMethod)}
      </p>
      <div className="grid two">
        <section className="card">
          <h2>Lines</h2>
          <table>
            <tbody>
              {order.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    <code>{l.sku}</code> {l.productName}
                    <div className="muted small">{l.variantTitle}</div>
                  </td>
                  <td className="num">× {l.quantity}</td>
                  <td className="num">
                    <Money minor={l.lineTotalMinor} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <OrderTotals order={order} />
          <h2>Payments</h2>
          <table>
            <tbody>
              {order.payments.map((p, i) => (
                <tr key={`${p.createdAt}-${i}`}>
                  <td>{humanize(p.kind)}</td>
                  <td>
                    <Status value={p.status} />
                  </td>
                  <td className="num">
                    <Money minor={p.amountMinor} />
                  </td>
                  <td className="muted small">{date(p.createdAt, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card">
          <h2>Ship to</h2>
          <address>
            {order.shipTo.recipientName}, {order.shipTo.line1}
            {order.shipTo.line2 && `, ${order.shipTo.line2}`}, {order.shipTo.city} {order.shipTo.region} {order.shipTo.postalCode}
          </address>
          <h2>History</h2>
          <OrderTimeline events={order.events} />
        </section>
      </div>
      {can(user, 'orders:manage') && order.allowedActions.length > 0 && (
        <section className="card">
          <h2>Update status</h2>
          <ActionForm action={transitionOrderAction} submitLabel="Update">
            <input type="hidden" name="orderNumber" value={order.number} />
            <div className="inline-fields">
              <div className="field">
                <label htmlFor="to">New status</label>
                <select id="to" name="to">
                  {order.allowedActions.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="note">Note</label>
                <input id="note" name="note" maxLength={500} />
              </div>
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}
