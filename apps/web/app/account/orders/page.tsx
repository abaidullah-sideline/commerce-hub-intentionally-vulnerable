import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, Money, Pagination, Status } from '@/components/ui';
import { date, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';

export const metadata: Metadata = { title: 'Your orders' };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const page = Math.max(1, Number(param((await searchParams).page)) || 1);
  const result = await (await getApi()).myOrders({ page });
  return (
    <>
      <h1>Your orders</h1>
      {result.items.length === 0 ? (
        <EmptyState title="No orders yet">
          <Link href="/products">Start shopping</Link>
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Placed</th>
                <th>Status</th>
                <th className="num">Items</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link href={`/account/orders/${o.number}`}>{o.number}</Link>
                  </td>
                  <td>{date(o.placedAt)}</td>
                  <td>
                    <Status value={o.status} />
                  </td>
                  <td className="num">{o.itemCount}</td>
                  <td className="num">
                    <Money minor={o.totalMinor} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination basePath="/account/orders" page={result.page} pageSize={result.pageSize} total={result.total} />
    </>
  );
}
