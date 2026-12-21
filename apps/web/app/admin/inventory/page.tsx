import type { Metadata } from 'next';
import { MANUAL_ADJUSTMENT_REASONS } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { FilterForm } from '@/components/admin/FilterForm';
import { Pagination } from '@/components/ui';
import { adjustInventoryAction } from '@/lib/actions/admin';
import { humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { can, requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Inventory' };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePermission('inventory:read');
  const canAdjust = can(user, 'inventory:write');
  const sp = await searchParams;
  const filters = { q: param(sp.q), warehouse: param(sp.warehouse), lowOnly: param(sp.lowOnly) === 'true' ? 'true' : undefined };
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const result = await (await getApi()).inventory({ ...filters, page });
  return (
    <>
      <h1>Inventory</h1>
      <FilterForm>
        <input name="q" defaultValue={filters.q} placeholder="SKU or product" aria-label="Search" maxLength={100} />
        <input name="warehouse" defaultValue={filters.warehouse} placeholder="Warehouse code" aria-label="Warehouse" maxLength={20} />
        <label className="check">
          <input type="checkbox" name="lowOnly" value="true" defaultChecked={filters.lowOnly === 'true'} /> Low stock only
        </label>
      </FilterForm>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Warehouse</th>
              <th className="num">On hand</th>
              <th className="num">Reserved</th>
              <th className="num">Available</th>
              <th className="num">Reorder at</th>
              {canAdjust && <th>Adjust</th>}
            </tr>
          </thead>
          <tbody>
            {result.items.map((r) => (
              <tr key={`${r.variantId}-${r.warehouseId}`}>
                <td>
                  <code>{r.sku}</code>
                  <div className="muted small">
                    {r.productName} · {r.variantTitle}
                  </div>
                </td>
                <td>{r.warehouseCode}</td>
                <td className="num">{r.onHand}</td>
                <td className="num">{r.reserved}</td>
                <td className="num">{r.low ? <span className="status cancelled">{r.available}</span> : r.available}</td>
                <td className="num">{r.reorderPoint}</td>
                {canAdjust && (
                  <td>
                    <ActionForm action={adjustInventoryAction} submitLabel="Apply" buttonClassName="secondary" className="row" resetOnSuccess>
                      <input type="hidden" name="variantId" value={r.variantId} />
                      <input type="hidden" name="warehouseId" value={r.warehouseId} />
                      <input name="delta" type="number" required aria-label={`Change for ${r.sku} at ${r.warehouseCode}`} style={{ width: 80 }} />
                      <select name="reason" aria-label="Reason" defaultValue="cycle_count">
                        {MANUAL_ADJUSTMENT_REASONS.map((reason) => (
                          <option key={reason} value={reason}>
                            {humanize(reason)}
                          </option>
                        ))}
                      </select>
                    </ActionForm>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination basePath="/admin/inventory" page={result.page} pageSize={result.pageSize} total={result.total} params={filters} />
    </>
  );
}
