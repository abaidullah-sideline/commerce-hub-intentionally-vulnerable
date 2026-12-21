import type { Metadata } from 'next';
import { REPORT_GRANULARITIES } from '@commerce-hub/domain';
import { FilterForm } from '@/components/admin/FilterForm';
import type { SalesReportDto, TopProductRowDto, ValuationRowDto } from '@commerce-hub/contracts';
import { Money, Notice } from '@/components/ui';
import { humanize, param, queryString } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { failure } from '@/lib/actions/state';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Reports' };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('reports:read');
  const sp = await searchParams;
  const today = new Date();
  const from = param(sp.from) ?? isoDay(new Date(today.getTime() - 29 * 86_400_000));
  const to = param(sp.to) ?? isoDay(today);
  const granularity = param(sp.granularity) ?? 'day';
  const data = await loadReports(from, to, granularity);
  return (
    <>
      <h1>Reports</h1>
      <FilterForm>
        <label>
          From <input type="date" name="from" defaultValue={from} />
        </label>
        <label>
          To <input type="date" name="to" defaultValue={to} />
        </label>
        <select name="granularity" defaultValue={granularity} aria-label="Group by">
          {REPORT_GRANULARITIES.map((g) => (
            <option key={g} value={g}>
              {humanize(g)}
            </option>
          ))}
        </select>
      </FilterForm>
      {'error' in data ? <Notice kind="error">{data.error}</Notice> : <ReportTables {...data} from={from} to={to} granularity={granularity} />}
    </>
  );
}

/** Loads all three reports; an invalid range yields a message instead of an error page. */
async function loadReports(from: string, to: string, granularity: string) {
  const api = await getApi();
  try {
    const [sales, top, valuation] = await Promise.all([
      api.salesReport({ from, to, granularity }),
      api.topProducts({ from, to, by: 'revenue', limit: 10 }),
      api.valuation(),
    ]);
    return { sales, top: top.items, valuation };
  } catch (error) {
    return { error: failure(error).message ?? 'Could not load reports.' };
  }
}

function ReportTables({
  sales,
  top,
  valuation,
  from,
  to,
  granularity,
}: {
  sales: SalesReportDto;
  top: TopProductRowDto[];
  valuation: { items: ValuationRowDto[]; totalMinor: number };
  from: string;
  to: string;
  granularity: string;
}) {
  return (
      <>
        <section className="card">
          <div className="spread">
            <h2>Sales</h2>
            <a href={`/api/admin/reports/sales${queryString({ from, to, granularity, format: 'csv' })}`} download>
              Download CSV
            </a>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Period</th>
                  <th className="num">Orders</th>
                  <th className="num">Gross</th>
                  <th className="num">Discounts</th>
                  <th className="num">Refunds</th>
                  <th className="num">Net</th>
                  <th className="num">Avg. order</th>
                </tr>
              </thead>
              <tbody>
                {[...sales.rows.map((r) => ({ label: r.bucket, r })), { label: 'Total', r: sales.totals }].map(({ label, r }) => (
                  <tr key={label} className={label === 'Total' ? 'total' : undefined}>
                    <td>{label}</td>
                    <td className="num">{r.orders}</td>
                    <td className="num">
                      <Money minor={r.grossMinor} />
                    </td>
                    <td className="num">
                      <Money minor={r.discountMinor} />
                    </td>
                    <td className="num">
                      <Money minor={r.refundMinor} />
                    </td>
                    <td className="num">
                      <Money minor={r.netMinor} />
                    </td>
                    <td className="num">
                      <Money minor={r.averageOrderMinor} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="grid two">
          <section className="card">
            <h2>Top products by revenue</h2>
            <table>
              <tbody>
                {top.map((t) => (
                  <tr key={t.sku}>
                    <td>
                      {t.productName}
                      <div className="muted small">
                        {t.variantTitle} · {t.sku}
                      </div>
                    </td>
                    <td className="num">{t.units}</td>
                    <td className="num">
                      <Money minor={t.revenueMinor} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card">
            <div className="spread">
              <h2>Inventory valuation</h2>
              <a href="/api/admin/reports/inventory-valuation?format=csv" download>
                CSV
              </a>
            </div>
            <table>
              <tbody>
                {valuation.items.map((v) => (
                  <tr key={v.category}>
                    <td>{v.category}</td>
                    <td className="num">{v.units}</td>
                    <td className="num">
                      <Money minor={v.retailValueMinor} />
                    </td>
                  </tr>
                ))}
                <tr className="total">
                  <td>Total</td>
                  <td />
                  <td className="num">
                    <Money minor={valuation.totalMinor} />
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>
      </>
  );
}
