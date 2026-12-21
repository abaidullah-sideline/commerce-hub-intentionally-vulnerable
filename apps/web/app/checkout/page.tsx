import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckoutForm } from '@/components/CheckoutForm';
import { EmptyState } from '@/components/ui';
import { getApi } from '@/lib/server/api';
import { requireUser } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Checkout' };

export default async function CheckoutPage() {
  await requireUser('/checkout');
  const api = await getApi();
  const [cart, options] = await Promise.all([api.cart(), api.checkoutOptions()]);
  if (cart.lines.length === 0) {
    return (
      <EmptyState title="Nothing to check out">
        <Link href="/products">Browse products</Link>
      </EmptyState>
    );
  }
  return (
    <div className="stack">
      <h1>Checkout</h1>
      <p className="muted">
        {cart.itemCount} item{cart.itemCount === 1 ? '' : 's'} · <Link href="/cart">Edit cart</Link>
      </p>
      <CheckoutForm options={options} />
    </div>
  );
}
