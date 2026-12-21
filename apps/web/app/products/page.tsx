import type { Metadata } from 'next';
import { PRODUCT_SORTS } from '@commerce-hub/contracts';
import { ProductCard } from '@/components/ProductCard';
import { EmptyState, Pagination } from '@/components/ui';
import { humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';

export const metadata: Metadata = { title: 'Shop' };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filters = {
    q: param(sp.q),
    category: param(sp.category),
    sort: (PRODUCT_SORTS as readonly string[]).includes(param(sp.sort) ?? '') ? param(sp.sort) : 'relevance',
    page: Math.max(1, Number(param(sp.page)) || 1),
  };
  const api = await getApi();
  const [{ categories }, results] = await Promise.all([api.categories(), api.searchProducts({ ...filters, pageSize: 24 })]);
  return (
    <div className="stack">
      <div className="spread">
        <h1>{filters.q ? `Results for “${filters.q}”` : 'All products'}</h1>
        <form className="row" action="/products">
          {filters.q && <input type="hidden" name="q" value={filters.q} />}
          <select name="category" defaultValue={filters.category ?? ''} aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => (
              <optgroup key={c.id} label={c.name}>
                <option value={c.slug}>All {c.name}</option>
                {c.children.map((child) => (
                  <option key={child.id} value={child.slug}>
                    {child.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select name="sort" defaultValue={filters.sort} aria-label="Sort">
            {PRODUCT_SORTS.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
          <button type="submit" className="secondary">
            Apply
          </button>
        </form>
      </div>
      {results.items.length === 0 ? (
        <EmptyState title="No products found">
          <p className="muted">Try a different search or category.</p>
        </EmptyState>
      ) : (
        <div className="grid products">
          {results.items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
      <Pagination basePath="/products" page={results.page} pageSize={results.pageSize} total={results.total} params={{ q: filters.q, category: filters.category, sort: filters.sort }} />
    </div>
  );
}
