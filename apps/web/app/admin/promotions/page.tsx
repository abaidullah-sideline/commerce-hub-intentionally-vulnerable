import type { Metadata } from 'next';
import type { PromotionDto } from '@commerce-hub/contracts';
import { PROMOTION_KINDS } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { Money, Status } from '@/components/ui';
import { createPromotionAction, togglePromotionAction } from '@/lib/actions/admin';
import { date, humanize, money } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Promotions' };

function describe(p: PromotionDto): string {
  if (p.kind === 'percent_off') return `${p.value / 100}% off`;
  if (p.kind === 'amount_off') return `${money(p.value)} off`;
  return 'Free shipping';
}

export default async function PromotionsPage() {
  await requirePermission('pricing:write');
  const { items } = await (await getApi()).promotions();
  return (
    <>
      <h1>Promotions</h1>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Code</th>
              <th>Offer</th>
              <th className="num">Minimum</th>
              <th>Window</th>
              <th className="num">Used</th>
              <th>State</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name}
                  {!p.stackable && <div className="muted small">Exclusive</div>}
                </td>
                <td>{p.code ? <code>{p.code}</code> : <span className="muted">Automatic</span>}</td>
                <td>{describe(p)}</td>
                <td className="num">{p.minSubtotalMinor > 0 ? <Money minor={p.minSubtotalMinor} /> : '—'}</td>
                <td className="small">
                  {date(p.startsAt)} – {p.endsAt ? date(p.endsAt) : 'open'}
                </td>
                <td className="num">
                  {p.usageCount}
                  {p.usageLimit !== null && ` / ${p.usageLimit}`}
                </td>
                <td>
                  <Status value={p.active ? 'active' : 'disabled'} />
                </td>
                <td>
                  <form action={togglePromotionAction}>
                    <input type="hidden" name="promotionId" value={p.id} />
                    <input type="hidden" name="active" value={p.active ? 'false' : 'true'} />
                    <button type="submit" className="link">
                      {p.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="card">
        <h2>New promotion</h2>
        <ActionForm action={createPromotionAction} submitLabel="Create promotion" resetOnSuccess>
          <div className="inline-fields">
            <div className="field">
              <label htmlFor="name">Name</label>
              <input id="name" name="name" required maxLength={80} />
            </div>
            <div className="field">
              <label htmlFor="code">Code (blank for automatic)</label>
              <input id="code" name="code" maxLength={20} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="kind">Type</label>
              <select id="kind" name="kind" defaultValue="percent_off">
                {PROMOTION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {humanize(k)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="value">Value (% or amount)</label>
              <input id="value" name="value" inputMode="decimal" />
            </div>
          </div>
          <div className="inline-fields">
            <div className="field">
              <label htmlFor="minSubtotal">Minimum subtotal</label>
              <input id="minSubtotal" name="minSubtotal" inputMode="decimal" />
            </div>
            <div className="field">
              <label htmlFor="startsAt">Starts</label>
              <input id="startsAt" name="startsAt" type="date" />
            </div>
            <div className="field">
              <label htmlFor="endsAt">Ends</label>
              <input id="endsAt" name="endsAt" type="date" />
            </div>
            <div className="field">
              <label htmlFor="usageLimit">Usage limit</label>
              <input id="usageLimit" name="usageLimit" type="number" min={1} />
            </div>
          </div>
          <label className="check">
            <input type="checkbox" name="stackable" defaultChecked /> Can combine with other promotions
          </label>
        </ActionForm>
      </section>
    </>
  );
}
