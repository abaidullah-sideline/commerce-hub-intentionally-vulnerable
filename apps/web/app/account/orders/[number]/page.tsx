import type { Metadata } from 'next';
import Link from 'next/link';
import { RETURN_REASONS } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { OrderTimeline } from '@/components/OrderTimeline';
import { OrderTotals } from '@/components/OrderTotals';
import { Money, Notice, Status } from '@/components/ui';
import { cancelOrderAction, requestReturnAction } from '@/lib/actions/account';
import { date, humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { orNotFound } from '@/lib/server/not-found';

export const metadata: Metadata = { title: 'Order details' };

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { number } = await params;
  const placed = param((await searchParams).placed) === '1';
  const { order } = await orNotFound((await getApi()).myOrder(number));
  const returnable = order.lines.filter((l) => l.returnableQuantity > 0);
  const returnOpen = order.returnDeadline !== null && new Date(order.returnDeadline) > new Date();
  return (
    <>
      <p className="breadcrumbs">
        <Link href="/account/orders">Orders</Link> / {order.number}
      </p>
      {placed && order.status === 'paid' && <Notice>Thank you — your order has been placed and payment confirmed.</Notice>}
      {placed && order.status === 'pending_payment' && (
        <Notice kind="warn">Your order is placed and payment is being reviewed. We will email you when it is confirmed.</Notice>
      )}
      <div className="spread">
        <h1>Order {order.number}</h1>
        <Status value={order.status} />
      </div>
      <p className="muted">
        Placed {date(order.placedAt, true)} · Payment <Status value={order.paymentStatus} /> · {humanize(order.shippingMethod)} delivery
      </p>
      <div className="grid two">
        <section className="card">
          <h2>Items</h2>
          <div className="table-wrap">
            <table>
              <tbody>
                {order.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.productName}
                      <div className="muted small">
                        {l.variantTitle} · {l.sku}
                        {l.isFinalSale && ' · Final sale'}
                      </div>
                    </td>
                    <td className="num">× {l.quantity}</td>
                    <td className="num">
                      <Money minor={l.lineTotalMinor} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <OrderTotals order={order} />
        </section>
        <section className="card">
          <h2>Ship to</h2>
          <address>
            {order.shipTo.recipientName}
            <br />
            {order.shipTo.line1}
            {order.shipTo.line2 && (
              <>
                <br />
                {order.shipTo.line2}
              </>
            )}
            <br />
            {order.shipTo.city}, {order.shipTo.region} {order.shipTo.postalCode}
          </address>
          <h2>History</h2>
          <OrderTimeline events={order.events} />
        </section>
      </div>
      {order.allowedActions.includes('cancelled') && (
        <section className="card">
          <h2>Cancel order</h2>
          <p className="muted">You can cancel until the order is being picked.</p>
          <ActionForm action={cancelOrderAction} submitLabel="Cancel order" buttonClassName="danger">
            <input type="hidden" name="orderNumber" value={order.number} />
          </ActionForm>
        </section>
      )}
      {order.status === 'delivered' && returnOpen && returnable.length > 0 && (
        <section className="card">
          <h2>Request a return</h2>
          <p className="muted">Returns are accepted until {date(order.returnDeadline)}.</p>
          <ActionForm action={requestReturnAction} submitLabel="Request return">
            <input type="hidden" name="orderNumber" value={order.number} />
            {returnable.map((l) => (
              <div key={l.id} className="inline-fields">
                <input type="hidden" name="orderLineId" value={l.id} />
                <div className="field">
                  <label htmlFor={`qty-${l.id}`}>
                    {l.productName} ({l.variantTitle})
                  </label>
                  <input id={`qty-${l.id}`} name={`quantity:${l.id}`} type="number" min={0} max={l.returnableQuantity} defaultValue={0} />
                </div>
              </div>
            ))}
            <div className="field">
              <label htmlFor="reason">Reason</label>
              <select id="reason" name="reason" required defaultValue="">
                <option value="" disabled>
                  Choose…
                </option>
                {RETURN_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {humanize(r)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="note">Note (optional)</label>
              <textarea id="note" name="note" maxLength={1000} rows={3} />
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}
