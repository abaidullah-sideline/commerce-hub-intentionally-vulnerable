import Link from 'next/link';
import type { AdminOrderSummaryDto } from '@commerce-hub/contracts';
import { date } from '@/lib/format';
import { Money, Status } from '../ui';

export function OrdersTable({ orders }: { orders: AdminOrderSummaryDto[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Customer</th>
            <th>Placed</th>
            <th>Status</th>
            <th>Payment</th>
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>
                <Link href={`/admin/orders/${o.number}`}>{o.number}</Link>
              </td>
              <td>
                {o.customerName}
                <div className="muted small">{o.customerEmail}</div>
              </td>
              <td>{date(o.placedAt, true)}</td>
              <td>
                <Status value={o.status} />
              </td>
              <td>
                <Status value={o.paymentStatus} />
              </td>
              <td className="num">
                <Money minor={o.totalMinor} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
