import type { OrderEventDto } from '@commerce-hub/contracts';
import { date, humanize } from '@/lib/format';

export function OrderTimeline({ events }: { events: OrderEventDto[] }) {
  return (
    <ol className="timeline">
      {events.map((e, i) => (
        <li key={`${e.createdAt}-${i}`}>
          <strong>{e.toStatus ? humanize(e.toStatus) : humanize(e.type)}</strong>
          <span className="muted small"> · {date(e.createdAt, true)}</span>
          {e.note && <div className="small">{e.note}</div>}
        </li>
      ))}
    </ol>
  );
}
