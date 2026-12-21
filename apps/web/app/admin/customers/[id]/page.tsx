import type { Metadata } from 'next';
import Link from 'next/link';
import { Money, Stat, Status } from '@/components/ui';
import { date } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { orNotFound } from '@/lib/server/not-found';
import { can, requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission('customers:read');
  const { id } = await params;
  const { customer, orders, addresses } = await orNotFound((await getApi()).customer(id));
  const linkOrders = can(user, 'orders:read_all');
  return (
    <>
      <p className="breadcrumbs">
        <Link href="/admin/customers">Customers</Link> / {customer.fullName}
      </p>
      <div className="spread">
        <h1>{customer.fullName}</h1>
        <Status value={customer.status} />
      </div>
      <p className="muted">
        {customer.email} · customer since {date(customer.createdAt)}
      </p>
      <div className="grid stats">
        <Stat label="Orders" value={customer.orderCount ?? orders.length} />
        <Stat label="Lifetime value" value={<Money minor={customer.lifetimeValueMinor ?? 0} />} />
      </div>
      <section className="card">
        <h2>Orders</h2>
        <table>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td>{linkOrders ? <Link href={`/admin/orders/${o.number}`}>{o.number}</Link> : o.number}</td>
                <td>{date(o.placedAt)}</td>
                <td>
                  <Status value={o.status} />
                </td>
                <td className="num">
                  <Money minor={o.totalMinor} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h2>Addresses</h2>
        <ul>
          {addresses.map((a) => (
            <li key={a.id}>
              {a.label}: {a.line1}, {a.city} {a.region} {a.postalCode}
              {a.isDefault && ' (default)'}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
