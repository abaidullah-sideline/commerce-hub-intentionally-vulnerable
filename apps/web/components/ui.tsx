import Link from 'next/link';
import type { ReactNode } from 'react';
import { humanize, money, queryString } from '@/lib/format';

export function Money({ minor, compareAt }: { minor: number; compareAt?: number | null }) {
  return (
    <span>
      {money(minor)}
      {compareAt ? (
        <>
          {' '}
          <s className="muted small">{money(compareAt)}</s>
        </>
      ) : null}
    </span>
  );
}

export function Status({ value }: { value: string }) {
  return <span className={`status ${value}`}>{humanize(value)}</span>;
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="card stat">
      <div className="value">{value}</div>
      <div className="label">{label}</div>
    </div>
  );
}

export function Notice({ kind = 'ok', children }: { kind?: 'ok' | 'error' | 'warn'; children: ReactNode }) {
  return <p className={`notice ${kind}`}>{children}</p>;
}

/** Previous/next links that preserve the current filters. */
export function Pagination({
  basePath,
  page,
  pageSize,
  total,
  params = {},
}: {
  basePath: string;
  page: number;
  pageSize: number;
  total: number;
  params?: Record<string, string | number | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="pagination" aria-label="Pagination">
      {page > 1 ? <Link href={`${basePath}${queryString({ ...params, page: page - 1 })}`}>← Previous</Link> : <span className="muted">← Previous</span>}
      <span className="muted small">
        Page {page} of {pages} · {total} results
      </span>
      {page < pages ? <Link href={`${basePath}${queryString({ ...params, page: page + 1 })}`}>Next →</Link> : <span className="muted">Next →</span>}
    </nav>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
