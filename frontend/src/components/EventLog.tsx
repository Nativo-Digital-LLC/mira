import { CircleAlert, CircleCheck, TriangleAlert, type LucideIcon } from 'lucide-react';
import { EVENT_LABELS, formatDateTime, type EventSeverity, type UPSEvent } from '../lib/ups';

const SEVERITY: Record<EventSeverity, { color: string; icon: LucideIcon; label: string }> = {
  info: { color: 'text-primary', icon: CircleCheck, label: 'Información' },
  warning: { color: 'text-tertiary', icon: TriangleAlert, label: 'Advertencia' },
  critical: { color: 'text-error', icon: CircleAlert, label: 'Crítico' },
};

/** Table of events, newest first. */
export function EventLog({ events }: { events: UPSEvent[] }) {
  if (!events.length) {
    return <p className="py-10 text-center text-sm text-muted">Sin eventos registrados. Aparecerán aquí en cuanto ocurran.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-muted">
          <tr className="border-b border-surface-container-highest">
            {['Gravedad', 'Evento', 'Descripción', 'Fecha'].map(title => <th key={title} scope="col" className="px-3 py-2 font-medium">{title}</th>)}
          </tr>
        </thead>
        <tbody>
          {events.map(event => {
            const { color, icon: Icon, label } = SEVERITY[event.severity];
            return (
              <tr key={event.id} className="border-b border-surface-container-highest align-top">
                <td className={`whitespace-nowrap px-3 py-2.5 ${color}`}><Icon size={14} aria-hidden className="mr-1.5 inline" />{label}</td>
                <td className="px-3 py-2.5 font-medium">{EVENT_LABELS[event.type] ?? event.type}</td>
                <td className="min-w-48 px-3 py-2.5">
                  {event.description}
                  {event.value && <span className="block break-words text-xs text-muted">{event.value}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted">{formatDateTime(event.timestamp)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
