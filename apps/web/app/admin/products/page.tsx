import type { Metadata } from 'next';
import Link from 'next/link';
import { PRODUCT_STATUSES } from '@commerce-hub/domain';
import { FilterForm } from '@/components/admin/FilterForm';
import { Money, Pagination, Status } from '@/components/ui';
import { humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Products' };

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('catalog:write');
  const sp = await searchParams;
  const filters = { q: param(sp.q), status: param(sp.status) };
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const result = await (await getApi()).adminProducts({ ...filters, page });
  return (
    <>
      <div className="spread">
        <h1>Products</h1>
        <Link className="button" href="/admin/products/new">
          New product
        </Link>
      </div>
      <FilterForm>
        <input name="q" defaultValue={filters.q} placeholder="Name, brand or SKU" aria-label="Search" maxLength={100} />
        <select name="status" defaultValue={filters.status ?? ''} aria-label="Status">
          <option value="">Any status</option>
          {PRODUCT_STATUSES.map((s) => (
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
              <th>Product</th>
              <th>Brand</th>
              <th>Status</th>
              <th className="num">Variants</th>
              <th className="num">From</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/admin/products/${p.id}`}>{p.name}</Link>
                </td>
                <td>{p.brand}</td>
                <td>
                  <Status value={p.status} />
                </td>
                <td className="num">{p.variants.length}</td>
                <td className="num">{p.variants.length > 0 && <Money minor={Math.min(...p.variants.map((v) => v.priceMinor))} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination basePath="/admin/products" page={result.page} pageSize={result.pageSize} total={result.total} params={filters} />
    </>
  );
}
