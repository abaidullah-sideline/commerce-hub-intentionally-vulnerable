import type { Metadata } from 'next';
import Link from 'next/link';
import { FilterForm } from '@/components/admin/FilterForm';
import { Money, Pagination, Status } from '@/components/ui';
import { date, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Customers' };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('customers:read');
  const sp = await searchParams;
  const filters = { q: param(sp.q) };
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const result = await (await getApi()).customers({ ...filters, page });
  return (
    <>
      <h1>Customers</h1>
      <FilterForm>
        <input name="q" defaultValue={filters.q} placeholder="Name or email" aria-label="Search" maxLength={100} />
      </FilterForm>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Joined</th>
              <th>Status</th>
              <th className="num">Orders</th>
              <th className="num">Lifetime value</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/admin/customers/${c.id}`}>{c.fullName}</Link>
                  <div className="muted small">{c.email}</div>
                </td>
                <td>{date(c.createdAt)}</td>
                <td>
                  <Status value={c.status} />
                </td>
                <td className="num">{c.orderCount ?? 0}</td>
                <td className="num">
                  <Money minor={c.lifetimeValueMinor ?? 0} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination basePath="/admin/customers" page={result.page} pageSize={result.pageSize} total={result.total} params={filters} />
    </>
  );
}
