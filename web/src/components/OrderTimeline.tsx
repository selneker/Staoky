import { fr } from '../lib/i18n/fr';
import type { OrderDetail } from '../lib/api/types';
import s from './Order.module.css';

const EVENT_LABELS: Record<string, string> = fr.order.events;

/** The API's events, oldest first whatever order they arrive in; English server messages are never printed. */
export function OrderTimeline({ timeline }: { timeline: OrderDetail['timeline'] }) {
  if (timeline.length === 0) return null;
  const events = timeline.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  return (
    <section aria-labelledby="timeline-title">
      <h2 id="timeline-title" className="ts-label-mono">
        {fr.order.timeline}
      </h2>
      <ol className={[s.timeline, 'ts-body-sm'].join(' ')}>
        {events.map((event, index) => (
          <li key={`${event.at}-${index}`}>
            <span>{EVENT_LABELS[event.type] ?? event.status ?? event.type}</span>
            <time dateTime={event.at}>{new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Indian/Antananarivo' }).format(new Date(event.at))}</time>
            {event.status && event.status !== 'PENDING' && event.type === 'DELIVERY_STATUS' ? <span className={s.eventNote}>{event.status}</span> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
