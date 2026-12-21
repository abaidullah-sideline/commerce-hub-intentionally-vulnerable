import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@commerce-hub/contracts';
import { AddToCartForm } from '@/components/AddToCartForm';
import { getApi } from '@/lib/server/api';

async function load(slug: string) {
  try {
    return (await (await getApi()).product(slug)).product;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const product = await load((await params).slug);
  return { title: product.name };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const product = await load((await params).slug);
  return (
    <div className="grid two">
      <section className="card">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link href="/products">Shop</Link>
          {product.breadcrumbs.map((b) => (
            <span key={b.slug}>
              {' / '}
              <Link href={`/products?category=${b.slug}`}>{b.name}</Link>
            </span>
          ))}
        </nav>
        <h1>{product.name}</h1>
        <p className="muted">{product.brand}</p>
        <p>{product.description}</p>
        {product.isFinalSale && <p className="notice warn">Final sale — this item cannot be returned.</p>}
      </section>
      <aside className="card">
        <AddToCartForm variants={product.variants} />
      </aside>
    </div>
  );
}
