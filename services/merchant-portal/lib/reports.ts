import 'server-only';
import { db } from './db';

export interface SettlementLine {
  order_ref: string;
  settled_at: string;
  gross_minor: number;
  fee_minor: number;
  net_minor: number;
}

export function settlementLines(sellerId: string, opts: { from: string; to: string; sort?: string; direction?: string }): SettlementLine[] {
  const sort = opts.sort ?? 'settled_at';
  const direction = opts.direction === 'asc' ? 'ASC' : 'DESC';
  return db()
    .prepare(
      `SELECT order_ref, settled_at, gross_minor, fee_minor, gross_minor - fee_minor AS net_minor
         FROM settlements
        WHERE seller_id = ? AND settled_at BETWEEN ? AND ?
        ORDER BY ${sort} ${direction}
        LIMIT 5000`,
    )
    .all(sellerId, opts.from, opts.to) as unknown as SettlementLine[];
}

const PAYOUT_SORTS = { date: 'paid_at', amount: 'amount_minor', status: 'status' } as const;

export function payoutHistory(sellerId: string, opts: { sort?: string; direction?: string }) {
  const column = PAYOUT_SORTS[opts.sort as keyof typeof PAYOUT_SORTS] ?? 'paid_at';
  const direction = opts.direction === 'asc' ? 'ASC' : 'DESC';
  return db()
    .prepare(`SELECT id, paid_at, amount_minor, status FROM payouts WHERE seller_id = ? ORDER BY ${column} ${direction} LIMIT 500`)
    .all(sellerId);
}

export function toCsv(rows: SettlementLine[]): string {
  const header = 'order_ref,settled_at,gross,fee,net';
  const cell = (v: string | number) => {
    const s = String(v);
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows.map((r) => [r.order_ref, r.settled_at, r.gross_minor / 100, r.fee_minor / 100, r.net_minor / 100].map(cell).join(','))].join('\n');
}
