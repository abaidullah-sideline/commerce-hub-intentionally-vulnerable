import { DomainError } from './errors.ts';

export const REPORT_GRANULARITIES = ['day', 'week', 'month'] as const;
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number];

export const MAX_REPORT_RANGE_DAYS = 366;

export interface DateRange {
  from: Date;
  to: Date;
}

/** Parses an inclusive YYYY-MM-DD range into [from, to) UTC instants and enforces the maximum span. */
export function parseReportRange(from: string, to: string): DateRange {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(from) || !iso.test(to)) throw new DomainError('VALIDATION', 'dates must use YYYY-MM-DD');
  const start = new Date(`${from}T00:00:00.000Z`);
  const endInclusive = new Date(`${to}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(endInclusive.getTime())) {
    throw new DomainError('VALIDATION', 'invalid date');
  }
  if (endInclusive < start) throw new DomainError('VALIDATION', 'end date must not be before start date');
  const end = new Date(endInclusive.getTime() + 24 * 60 * 60 * 1000);
  const days = (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000);
  if (days > MAX_REPORT_RANGE_DAYS) throw new DomainError('VALIDATION', `range cannot exceed ${MAX_REPORT_RANGE_DAYS} days`);
  return { from: start, to: end };
}

/** Bucket key for a timestamp: YYYY-MM-DD for days, ISO week start (Monday) for weeks, YYYY-MM for months. */
export function bucketKey(timestamp: string | Date, granularity: ReportGranularity): string {
  const d = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  const day = d.toISOString().slice(0, 10);
  if (granularity === 'day') return day;
  if (granularity === 'month') return day.slice(0, 7);
  const weekday = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - weekday));
  return monday.toISOString().slice(0, 10);
}

export interface SalesRow {
  bucket: string;
  orders: number;
  grossMinor: number;
  discountMinor: number;
  refundMinor: number;
  netMinor: number;
  averageOrderMinor: number;
}

export interface OrderFact {
  placedAt: string;
  totalMinor: number;
  discountMinor: number;
  refundedMinor: number;
}

export function summarizeSales(facts: readonly OrderFact[], granularity: ReportGranularity): SalesRow[] {
  const buckets = new Map<string, SalesRow>();
  for (const fact of facts) {
    const key = bucketKey(fact.placedAt, granularity);
    const row = buckets.get(key) ?? {
      bucket: key,
      orders: 0,
      grossMinor: 0,
      discountMinor: 0,
      refundMinor: 0,
      netMinor: 0,
      averageOrderMinor: 0,
    };
    row.orders += 1;
    row.grossMinor += fact.totalMinor;
    row.discountMinor += fact.discountMinor;
    row.refundMinor += fact.refundedMinor;
    row.netMinor = row.grossMinor - row.refundMinor;
    row.averageOrderMinor = Math.round(row.grossMinor / row.orders);
    buckets.set(key, row);
  }
  return [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));
}

/**
 * Escapes a value for CSV. Values that a spreadsheet would interpret as a
 * formula (leading =, +, -, @, tab or carriage return) are prefixed with a
 * single quote so exported reports open as inert text.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'number' ? String(value) : String(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}
