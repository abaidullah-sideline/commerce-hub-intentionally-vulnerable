import type { Metadata } from 'next';
import { ORDER_STATUSES } from '@commerce-hub/domain';
import { FilterForm } from '@/components/admin/FilterForm';
import { OrdersTable } from '@/components/admin/OrdersTable';
import { Pagination } from '@/components/ui';
import { humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Orders' };

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('orders:read_all');
  const sp = await searchParams;
  const filters = { q: param(sp.q), status: param(sp.status) };
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const result = await (await getApi()).adminOrders({ ...filters, page });
  return (
    <>
      <h1>Orders</h1>
      <FilterForm>
        <input name="q" defaultValue={filters.q} placeholder="Order number, name or email" aria-label="Search" maxLength={100} />
        <select name="status" defaultValue={filters.status ?? ''} aria-label="Status">
          <option value="">Any status</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
      </FilterForm>
      <OrdersTable orders={result.items} />
      <Pagination basePath="/admin/orders" page={result.page} pageSize={result.pageSize} total={result.total} params={filters} />
    </>
  );
}
