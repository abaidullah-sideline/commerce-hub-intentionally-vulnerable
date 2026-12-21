import Link from 'next/link';
import { ProductCard } from '@/components/ProductCard';
import { getApi } from '@/lib/server/api';

export default async function HomePage() {
  const api = await getApi();
  const [{ categories }, newest] = await Promise.all([api.categories(), api.searchProducts({ sort: 'newest', pageSize: 8 })]);
  return (
    <div className="stack">
      <section className="card">
        <h1>Everyday goods, thoughtfully made.</h1>
        <p className="muted">Browse apparel, home, outdoor and stationery from our fabricated catalogue. Checkout uses simulated payments only.</p>
        <Link className="button" href="/products">
          Shop all products
        </Link>
      </section>
      <section>
        <h2>Shop by category</h2>
        <div className="grid stats">
          {categories.map((c) => (
            <Link key={c.id} href={`/products?category=${c.slug}`} className="card">
              <strong>{c.name}</strong>
              <div className="muted small">{c.children.map((child) => child.name).join(' · ')}</div>
            </Link>
          ))}
        </div>
      </section>
      <section>
        <h2>New arrivals</h2>
        <div className="grid products">
          {newest.items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>
    </div>
  );
}
