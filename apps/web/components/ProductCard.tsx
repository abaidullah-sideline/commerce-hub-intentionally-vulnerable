import Link from 'next/link';
import type { ProductSummary } from '@commerce-hub/contracts';
import { Money } from './ui';

export function ProductCard({ product }: { product: ProductSummary }) {
  return (
    <Link href={`/products/${product.slug}`} className="card product-card">
      <div className="swatch" aria-hidden="true">
        {product.name.charAt(0)}
      </div>
      <strong>{product.name}</strong>
      <span className="muted small">
        {product.brand} · {product.categoryName}
      </span>
      <span>
        From <Money minor={product.fromPriceMinor} compareAt={product.compareAtMinor} />
      </span>
      {!product.inStock && <span className="status cancelled">Out of stock</span>}
    </Link>
  );
}
