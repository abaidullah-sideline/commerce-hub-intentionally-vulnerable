import type { Metadata } from 'next';
import { EmptyState, Pagination } from '@/components/ui';
import { date, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Email outbox' };

export default async function OutboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('outbox:read');
  const page = Math.max(1, Number(param((await searchParams).page)) || 1);
  const result = await (await getApi()).outbox({ page });
  return (
    <>
      <h1>Email outbox</h1>
      <p className="muted">Messages the worker would have sent. Nothing leaves this machine; delivery is recorded locally.</p>
      {result.items.length === 0 && <EmptyState title="No messages delivered yet" />}
      {result.items.map((m) => (
        <details key={m.id} className="card">
          <summary>
            <strong>{m.subject}</strong> → {m.toAddress} <span className="muted small">· {date(m.deliveredAt, true)}</span>
          </summary>
          <p style={{ whiteSpace: 'pre-line' }}>{m.body}</p>
        </details>
      ))}
      <Pagination basePath="/admin/outbox" page={result.page} pageSize={result.pageSize} total={result.total} />
    </>
  );
}
