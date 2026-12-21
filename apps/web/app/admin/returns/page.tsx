import type { Metadata } from 'next';
import Link from 'next/link';
import { RETURN_STATUSES } from '@commerce-hub/domain';
import { FilterForm } from '@/components/admin/FilterForm';
import { Money, Pagination, Status } from '@/components/ui';
import { date, humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Returns' };

export default async function AdminReturnsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('returns:decide');
  const sp = await searchParams;
  const filters = { status: param(sp.status) };
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const result = await (await getApi()).adminReturns({ ...filters, page });
  return (
    <>
      <h1>Returns</h1>
      <FilterForm>
        <select name="status" defaultValue={filters.status ?? ''} aria-label="Status">
          <option value="">Any status</option>
          {RETURN_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
      </FilterForm>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Return</th>
              <th>Order</th>
              <th>Customer</th>
              <th>Reason</th>
              <th>Status</th>
              <th>Requested</th>
              <th className="num">Refund</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/admin/returns/${r.number}`}>{r.number}</Link>
                </td>
                <td>{r.orderNumber}</td>
                <td>{r.customer?.fullName}</td>
                <td>{humanize(r.reason)}</td>
                <td>
                  <Status value={r.status} />
                </td>
                <td>{date(r.createdAt)}</td>
                <td className="num">
                  <Money minor={r.status === 'refunded' ? r.refundMinor : r.estimatedRefundMinor} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination basePath="/admin/returns" page={result.page} pageSize={result.pageSize} total={result.total} params={filters} />
    </>
  );
}
