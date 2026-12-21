import type { Metadata } from 'next';
import { SIMULATED_TAX_RATES_BPS } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { EmptyState } from '@/components/ui';
import { addAddressAction, deleteAddressAction, makeDefaultAddressAction } from '@/lib/actions/account';
import { getApi } from '@/lib/server/api';

export const metadata: Metadata = { title: 'Addresses' };

export default async function AddressesPage() {
  const { items } = await (await getApi()).addresses();
  return (
    <>
      <h1>Addresses</h1>
      {items.length === 0 && <EmptyState title="No saved addresses yet" />}
      <div className="grid two">
        {items.map((a) => (
          <div key={a.id} className="card">
            <h3>
              {a.label} {a.isDefault && <span className="status active">Default</span>}
            </h3>
            <address>
              {a.recipientName}
              <br />
              {a.line1}
              {a.line2 && (
                <>
                  <br />
                  {a.line2}
                </>
              )}
              <br />
              {a.city}, {a.region} {a.postalCode}
            </address>
            <div className="row">
              {!a.isDefault && (
                <form action={makeDefaultAddressAction}>
                  <input type="hidden" name="addressId" value={a.id} />
                  <button type="submit" className="link">
                    Make default
                  </button>
                </form>
              )}
              <form action={deleteAddressAction}>
                <input type="hidden" name="addressId" value={a.id} />
                <button type="submit" className="link">
                  Delete
                </button>
              </form>
            </div>
          </div>
        ))}
      </div>
      <section className="card">
        <h2>Add an address</h2>
        <ActionForm action={addAddressAction} submitLabel="Save address" resetOnSuccess>
          <div className="inline-fields">
            <div className="field">
              <label htmlFor="label">Label</label>
              <input id="label" name="label" placeholder="Home" maxLength={40} />
            </div>
            <div className="field">
              <label htmlFor="recipientName">Recipient</label>
              <input id="recipientName" name="recipientName" required maxLength={120} autoComplete="name" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="line1">Address line 1</label>
            <input id="line1" name="line1" required maxLength={160} autoComplete="address-line1" />
          </div>
          <div className="field">
            <label htmlFor="line2">Address line 2 (optional)</label>
            <input id="line2" name="line2" maxLength={160} autoComplete="address-line2" />
          </div>
          <div className="inline-fields">
            <div className="field">
              <label htmlFor="city">City</label>
              <input id="city" name="city" required maxLength={80} autoComplete="address-level2" />
            </div>
            <div className="field">
              <label htmlFor="region">Region</label>
              <select id="region" name="region" required defaultValue="">
                <option value="" disabled>
                  Choose…
                </option>
                {Object.keys(SIMULATED_TAX_RATES_BPS).map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="postalCode">Postal code</label>
              <input id="postalCode" name="postalCode" required maxLength={12} autoComplete="postal-code" />
            </div>
          </div>
          <label className="check">
            <input type="checkbox" name="isDefault" /> Make this my default address
          </label>
        </ActionForm>
      </section>
    </>
  );
}
