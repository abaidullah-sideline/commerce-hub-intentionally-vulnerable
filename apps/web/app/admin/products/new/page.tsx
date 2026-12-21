import type { Metadata } from 'next';
import { PRODUCT_STATUSES } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { createProductAction } from '@/lib/actions/admin';
import { humanize } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { categoryOptions } from '@/lib/server/categories';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'New product' };

export default async function NewProductPage() {
  await requirePermission('catalog:write');
  const { categories } = await (await getApi()).categories();
  return (
    <>
      <h1>New product</h1>
      <ActionForm action={createProductAction} submitLabel="Create product" className="card">
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required maxLength={120} />
        </div>
        <div className="inline-fields">
          <div className="field">
            <label htmlFor="brand">Brand</label>
            <input id="brand" name="brand" required maxLength={80} />
          </div>
          <div className="field">
            <label htmlFor="categoryId">Category</label>
            <select id="categoryId" name="categoryId" required defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {categoryOptions(categories).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue="draft">
              {PRODUCT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="description">Description</label>
          <textarea id="description" name="description" rows={4} maxLength={5000} />
        </div>
        <label className="check">
          <input type="checkbox" name="isFinalSale" /> Final sale (not returnable)
        </label>
        <h2>First variant</h2>
        <div className="inline-fields">
          <div className="field">
            <label htmlFor="sku">SKU</label>
            <input id="sku" name="sku" required maxLength={44} placeholder="ABC-123" />
          </div>
          <div className="field">
            <label htmlFor="variantTitle">Title</label>
            <input id="variantTitle" name="variantTitle" maxLength={60} placeholder="Default" />
          </div>
          <div className="field">
            <label htmlFor="price">Price</label>
            <input id="price" name="price" required inputMode="decimal" placeholder="19.99" />
          </div>
          <div className="field">
            <label htmlFor="compareAt">Compare-at price</label>
            <input id="compareAt" name="compareAt" inputMode="decimal" />
          </div>
          <div className="field">
            <label htmlFor="weightGrams">Weight (g)</label>
            <input id="weightGrams" name="weightGrams" type="number" min={0} max={100000} />
          </div>
        </div>
      </ActionForm>
    </>
  );
}
