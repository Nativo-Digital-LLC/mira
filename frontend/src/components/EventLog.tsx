import { EVENT_LABELS, formatDateTime, type EventSeverity, type UPSEvent } from '../lib/ups';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

const SEVERITY: Record<EventSeverity, { color: string; label: string }> = {
  info: { color: 'text-muted-foreground', label: 'Información' },
  warning: { color: 'text-warning', label: 'Advertencia' },
  critical: { color: 'text-destructive', label: 'Crítico' },
};

/** Table of events, newest first. */
export function EventLog({ events }: { events: UPSEvent[] }) {
  if (!events.length) {
    return <p className="py-10 text-center text-muted-foreground">Sin eventos registrados. Aparecerán aquí en cuanto ocurran.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>{['Cuándo', 'Evento', 'Detalle', 'Gravedad'].map(title => <TableHead key={title} scope="col">{title}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {events.map(event => (
          <TableRow key={event.id}>
            <TableCell className="figures whitespace-nowrap text-muted-foreground">{formatDateTime(event.timestamp)}</TableCell>
            <TableCell className="min-w-44 font-medium">{EVENT_LABELS[event.type] ?? event.type}</TableCell>
            <TableCell className="min-w-56 text-muted-foreground">
              {event.description}
              {event.value && <span className="block text-sm break-words">{event.value}</span>}
            </TableCell>
            <TableCell className={SEVERITY[event.severity].color}>{SEVERITY[event.severity].label}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Latest events in short form. */
export function RecentEvents({ events }: { events: UPSEvent[] }) {
  if (!events.length) return <p className="border-t py-4 text-muted-foreground">Sin eventos registrados.</p>;
  return (
    <ol className="divide-y border-t">
      {events.map(event => (
        <li key={event.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 py-3">
          <time dateTime={new Date(event.timestamp).toISOString()} className="figures text-muted-foreground">
            {new Date(event.timestamp).toLocaleString('es-DO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}
          </time>
          <div>
            <p className={`font-medium ${event.severity === 'info' ? '' : SEVERITY[event.severity].color}`}>{EVENT_LABELS[event.type] ?? event.type}</p>
            <p className="break-words text-muted-foreground">{event.description}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
