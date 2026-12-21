import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { EmptyState, Money, Notice } from '@/components/ui';
import { applyCouponAction, removeCartLineAction, removeCouponAction, updateCartLineAction } from '@/lib/actions/cart';
import { getApi } from '@/lib/server/api';

export const metadata: Metadata = { title: 'Cart' };

export default async function CartPage() {
  const cart = await (await getApi()).cart();
  if (cart.lines.length === 0) {
    return (
      <EmptyState title="Your cart is empty">
        <Link href="/products">Continue shopping</Link>
      </EmptyState>
    );
  }
  return (
    <div className="grid two">
      <section className="stack">
        <h1>Cart</h1>
        {cart.warnings.map((w) => (
          <Notice key={w} kind="warn">
            {w}
          </Notice>
        ))}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Price</th>
                <th>Quantity</th>
                <th className="num">Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cart.lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    <Link href={`/products/${line.productSlug}`}>{line.productName}</Link>
                    <div className="muted small">
                      {line.variantTitle} · {line.sku}
                    </div>
                  </td>
                  <td className="num">
                    <Money minor={line.unitPriceMinor} />
                  </td>
                  <td>
                    <ActionForm action={updateCartLineAction} submitLabel="Update" buttonClassName="secondary" className="row">
                      <input type="hidden" name="lineId" value={line.id} />
                      <input name="quantity" type="number" min={0} max={20} defaultValue={line.quantity} aria-label={`Quantity of ${line.productName}`} style={{ width: 70 }} />
                    </ActionForm>
                  </td>
                  <td className="num">
                    <Money minor={line.lineTotalMinor} />
                    {line.discountMinor > 0 && (
                      <div className="muted small">
                        −<Money minor={line.discountMinor} />
                      </div>
                    )}
                  </td>
                  <td>
                    <form action={removeCartLineAction}>
                      <input type="hidden" name="lineId" value={line.id} />
                      <button type="submit" className="link">
                        Remove
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <aside className="card stack">
        <h2>Summary</h2>
        <table className="summary-table">
          <tbody>
            <tr>
              <td>Subtotal</td>
              <td className="num">
                <Money minor={cart.quote.subtotalMinor} />
              </td>
            </tr>
            {cart.quote.appliedPromotions.map((p) => (
              <tr key={p.promotionId}>
                <td>{p.name}</td>
                <td className="num">{p.kind === 'free_shipping' ? 'Free shipping' : <>−<Money minor={p.discountMinor} /></>}</td>
              </tr>
            ))}
            <tr className="total">
              <td>Before shipping &amp; tax</td>
              <td className="num">
                <Money minor={cart.quote.subtotalMinor - cart.quote.discountMinor} />
              </td>
            </tr>
          </tbody>
        </table>
        {cart.couponCode ? (
          <form action={removeCouponAction} className="spread">
            <span>
              Code <code>{cart.couponCode}</code>
            </span>
            <button type="submit" className="link">
              Remove code
            </button>
          </form>
        ) : (
          <ActionForm action={applyCouponAction} submitLabel="Apply code" buttonClassName="secondary">
            <div className="field">
              <label htmlFor="code">Promotion code</label>
              <input id="code" name="code" maxLength={40} autoComplete="off" />
            </div>
          </ActionForm>
        )}
        <Link className="button" href="/checkout">
          Checkout
        </Link>
      </aside>
    </div>
  );
}
