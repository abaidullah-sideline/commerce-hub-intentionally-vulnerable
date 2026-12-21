import type { Metadata } from 'next';
import Link from 'next/link';
import { PRODUCT_STATUSES } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { Notice, Status } from '@/components/ui';
import { addVariantAction, updateProductAction, updateVariantAction } from '@/lib/actions/admin';
import { date, humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { categoryOptions } from '@/lib/server/categories';
import { orNotFound } from '@/lib/server/not-found';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Edit product' };

const decimal = (minor: number | null) => (minor === null ? '' : (minor / 100).toFixed(2));

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission('catalog:write');
  const { id } = await params;
  const created = param((await searchParams).created) === '1';
  const api = await getApi();
  const [{ product }, { categories }] = await Promise.all([orNotFound(api.adminProduct(id)), api.categories()]);
  return (
    <>
      <p className="breadcrumbs">
        <Link href="/admin/products">Products</Link> / {product.name}
      </p>
      {created && <Notice>Product created.</Notice>}
      <div className="spread">
        <h1>{product.name}</h1>
        <Status value={product.status} />
      </div>
      <p className="muted small">
        Updated {date(product.updatedAt, true)} · {product.status === 'active' && <Link href={`/products/${product.slug}`}>View in store</Link>}
      </p>
      <ActionForm action={updateProductAction} submitLabel="Save product" className="card">
        <input type="hidden" name="productId" value={product.id} />
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" defaultValue={product.name} required maxLength={120} />
        </div>
        <div className="inline-fields">
          <div className="field">
            <label htmlFor="brand">Brand</label>
            <input id="brand" name="brand" defaultValue={product.brand} required maxLength={80} />
          </div>
          <div className="field">
            <label htmlFor="categoryId">Category</label>
            <select id="categoryId" name="categoryId" defaultValue={product.categoryId}>
              {categoryOptions(categories).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={product.status}>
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
          <textarea id="description" name="description" rows={5} maxLength={5000} defaultValue={product.description} />
        </div>
        <label className="check">
          <input type="checkbox" name="isFinalSale" defaultChecked={product.isFinalSale} /> Final sale (not returnable)
        </label>
      </ActionForm>

      <h2>Variants</h2>
      {product.variants.map((v) => (
        <ActionForm key={v.id} action={updateVariantAction} submitLabel="Save variant" buttonClassName="secondary" className="card">
          <input type="hidden" name="productId" value={product.id} />
          <input type="hidden" name="variantId" value={v.id} />
          <p>
            <code>{v.sku}</code>
          </p>
          <div className="inline-fields">
            <div className="field">
              <label htmlFor={`title-${v.id}`}>Title</label>
              <input id={`title-${v.id}`} name="title" defaultValue={v.title} required maxLength={60} />
            </div>
            <div className="field">
              <label htmlFor={`price-${v.id}`}>Price</label>
              <input id={`price-${v.id}`} name="price" defaultValue={decimal(v.priceMinor)} required inputMode="decimal" />
            </div>
            <div className="field">
              <label htmlFor={`compare-${v.id}`}>Compare-at</label>
              <input id={`compare-${v.id}`} name="compareAt" defaultValue={decimal(v.compareAtMinor)} inputMode="decimal" />
            </div>
            <div className="field">
              <label htmlFor={`status-${v.id}`}>Status</label>
              <select id={`status-${v.id}`} name="status" defaultValue={v.status}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
        </ActionForm>
      ))}
      <section className="card">
        <h3>Add a variant</h3>
        <ActionForm action={addVariantAction} submitLabel="Add variant" resetOnSuccess>
          <input type="hidden" name="productId" value={product.id} />
          <div className="inline-fields">
            <div className="field">
              <label htmlFor="new-sku">SKU</label>
              <input id="new-sku" name="sku" required maxLength={44} />
            </div>
            <div className="field">
              <label htmlFor="new-title">Title</label>
              <input id="new-title" name="title" required maxLength={60} />
            </div>
            <div className="field">
              <label htmlFor="new-price">Price</label>
              <input id="new-price" name="price" required inputMode="decimal" />
            </div>
          </div>
        </ActionForm>
      </section>
    </>
  );
}
