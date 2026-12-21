import type { Metadata } from 'next';
import { EmptyState, Pagination } from '@/components/ui';
import { markNotificationReadAction } from '@/lib/actions/account';
import { date, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';

export const metadata: Metadata = { title: 'Messages' };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const page = Math.max(1, Number(param((await searchParams).page)) || 1);
  const result = await (await getApi()).notifications({ page });
  return (
    <>
      <h1>Messages {result.unread > 0 && <span className="muted small">({result.unread} unread)</span>}</h1>
      {result.items.length === 0 && <EmptyState title="No messages" />}
      {result.items.map((n) => (
        <article key={n.id} className="card">
          <div className="spread">
            <h3>{n.readAt ? n.subject : <strong>{n.subject}</strong>}</h3>
            <span className="muted small">{date(n.createdAt, true)}</span>
          </div>
          <p style={{ whiteSpace: 'pre-line' }}>{n.body}</p>
          {!n.readAt && (
            <form action={markNotificationReadAction}>
              <input type="hidden" name="notificationId" value={n.id} />
              <button type="submit" className="link">
                Mark as read
              </button>
            </form>
          )}
        </article>
      ))}
      <Pagination basePath="/account/notifications" page={result.page} pageSize={result.pageSize} total={result.total} />
    </>
  );
}
