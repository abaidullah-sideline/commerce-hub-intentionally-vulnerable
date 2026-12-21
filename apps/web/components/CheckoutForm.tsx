'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import type { CheckoutOptionsDto, CheckoutQuoteRequest, QuoteDto, SimulatedPaymentToken } from '@commerce-hub/contracts';
import type { ShippingMethod } from '@commerce-hub/domain';
import { placeOrderAction, quoteAction } from '@/lib/actions/checkout';
import { money } from '@/lib/format';

type NewAddress = { recipientName: string; line1: string; line2: string; city: string; region: string; postalCode: string };

const emptyAddress: NewAddress = { recipientName: '', line1: '', line2: '', city: '', region: '', postalCode: '' };

function newIdempotencyKey(): string {
  return `chk_${crypto.randomUUID().replace(/-/g, '')}`;
}

export function CheckoutForm({ options }: { options: CheckoutOptionsDto }) {
  const defaultAddress = options.addresses.find((a) => a.isDefault) ?? options.addresses[0];
  const [addressId, setAddressId] = useState<string>(defaultAddress?.id ?? 'new');
  const [address, setAddress] = useState<NewAddress>(emptyAddress);
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>(options.shippingOptions[0]?.method ?? 'standard');
  const [paymentToken, setPaymentToken] = useState<SimulatedPaymentToken>('sim_card_approved');
  // Each quote remembers the request it priced, so a stale total is never shown.
  const [priced, setPriced] = useState<{ request: CheckoutQuoteRequest; quote: QuoteDto } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // One key per checkout attempt: retries after a network error reuse it, so
  // the server returns the original order instead of creating a second one.
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [pending, startTransition] = useTransition();

  const addressComplete = addressId !== 'new' || (address.recipientName && address.line1 && address.city && address.region && address.postalCode);
  const request = useMemo<CheckoutQuoteRequest | null>(() => {
    if (!addressComplete) return null;
    const destination =
      addressId === 'new'
        ? { address: { ...address, line2: address.line2 || null, country: 'US' as const } }
        : { addressId };
    return { destination, shippingMethod };
  }, [addressId, address, shippingMethod, addressComplete]);

  useEffect(() => {
    if (!request) return;
    let current = true;
    const timer = setTimeout(() => {
      quoteAction(request).then((result) => {
        if (!current) return;
        if (result.ok) {
          setPriced({ request, quote: result.quote });
          setMessage(null);
        } else {
          setPriced(null);
          setMessage(result.message);
        }
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [request]);

  const shownQuote = request && priced?.request === request ? priced.quote : null;

  function placeOrder() {
    if (!request || !shownQuote) return;
    const expectedTotalMinor = shownQuote.totalMinor;
    startTransition(async () => {
      const result = await placeOrderAction({ ...request, paymentToken, expectedTotalMinor }, idempotencyKey);
      // Only reached on failure; success redirects to the order page.
      setMessage(result.message);
      const refreshed = await quoteAction(request);
      if (refreshed.ok) setPriced({ request, quote: refreshed.quote });
    });
  }

  const update = (field: keyof NewAddress) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setAddress((a) => ({ ...a, [field]: e.target.value }));

  return (
    <div className="grid two">
      <div className="stack">
        <fieldset className="card">
          <legend>Shipping address</legend>
          {options.addresses.map((a) => (
            <label key={a.id} className="check">
              <input type="radio" name="addressId" value={a.id} checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
              <span>
                <strong>{a.label}</strong> — {a.recipientName}, {a.line1}, {a.city} {a.region} {a.postalCode}
              </span>
            </label>
          ))}
          <label className="check">
            <input type="radio" name="addressId" value="new" checked={addressId === 'new'} onChange={() => setAddressId('new')} />
            <span>Ship to a new address</span>
          </label>
          {addressId === 'new' && (
            <div className="stack">
              <div className="field">
                <label htmlFor="recipientName">Recipient</label>
                <input id="recipientName" value={address.recipientName} onChange={update('recipientName')} maxLength={120} autoComplete="name" />
              </div>
              <div className="field">
                <label htmlFor="line1">Address line 1</label>
                <input id="line1" value={address.line1} onChange={update('line1')} maxLength={160} autoComplete="address-line1" />
              </div>
              <div className="field">
                <label htmlFor="line2">Address line 2 (optional)</label>
                <input id="line2" value={address.line2} onChange={update('line2')} maxLength={160} autoComplete="address-line2" />
              </div>
              <div className="inline-fields">
                <div className="field">
                  <label htmlFor="city">City</label>
                  <input id="city" value={address.city} onChange={update('city')} maxLength={80} autoComplete="address-level2" />
                </div>
                <div className="field">
                  <label htmlFor="region">Region</label>
                  <select id="region" value={address.region} onChange={update('region')}>
                    <option value="">Choose…</option>
                    {options.regions.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="postalCode">Postal code</label>
                  <input id="postalCode" value={address.postalCode} onChange={update('postalCode')} maxLength={12} autoComplete="postal-code" />
                </div>
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="card">
          <legend>Delivery</legend>
          {options.shippingOptions.map((o) => (
            <label key={o.method} className="check">
              <input type="radio" name="shippingMethod" value={o.method} checked={shippingMethod === o.method} onChange={() => setShippingMethod(o.method)} />
              <span>
                {o.label} — {o.baseMinor === 0 ? 'Free' : money(o.baseMinor)}
                {o.freeOverMinor !== null && <span className="muted small"> (free over {money(o.freeOverMinor)})</span>}
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="card">
          <legend>Payment (simulated)</legend>
          <p className="muted small">This store uses a simulated payment provider. No card details are collected.</p>
          {options.paymentMethods.map((p) => (
            <label key={p.token} className="check">
              <input
                type="radio"
                name="paymentToken"
                value={p.token}
                checked={paymentToken === p.token}
                onChange={() => setPaymentToken(p.token as SimulatedPaymentToken)}
              />
              <span>{p.label}</span>
            </label>
          ))}
        </fieldset>
      </div>

      <aside className="card stack" aria-live="polite">
        <h2>Order total</h2>
        {shownQuote ? (
          <table className="summary-table">
            <tbody>
              <tr>
                <td>Subtotal</td>
                <td className="num">{money(shownQuote.subtotalMinor)}</td>
              </tr>
              {shownQuote.discountMinor > 0 && (
                <tr>
                  <td>Discounts</td>
                  <td className="num">−{money(shownQuote.discountMinor)}</td>
                </tr>
              )}
              <tr>
                <td>Shipping</td>
                <td className="num">{money(shownQuote.shippingMinor - shownQuote.shippingDiscountMinor)}</td>
              </tr>
              <tr>
                <td>Tax</td>
                <td className="num">{money(shownQuote.taxMinor)}</td>
              </tr>
              <tr className="total">
                <td>Total</td>
                <td className="num">{money(shownQuote.totalMinor)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="muted">{addressComplete ? 'Calculating…' : 'Enter a shipping address to see your total.'}</p>
        )}
        {message && (
          <p role="alert" className="notice error">
            {message}
          </p>
        )}
        <button type="button" onClick={placeOrder} disabled={!shownQuote || pending} aria-busy={pending}>
          {pending ? 'Placing order…' : 'Place order'}
        </button>
      </aside>
    </div>
  );
}
