import { useState } from 'react';
import { EventLog } from '../components/EventLog';
import { LoadError, Loading } from '../components/Notice';
import { PageHeader } from '../components/Reading';
import { Segmented } from '../components/Segmented';
import type { Resource } from '../hooks/useLiveUps';
import type { EventSeverity, UPSEvent } from '../lib/ups';

type Filter = 'all' | EventSeverity;

/** Latest events, filterable by severity. */
export function EventsPage({ events: { items, error }, onRetry }: { events: Resource<UPSEvent>; onRetry: () => void }) {
  const events = items ?? [];
  const [filter, setFilter] = useState<Filter>('all');
  const count = (severity: EventSeverity) => events.filter(event => event.severity === severity).length;
  return (
    <>
      <PageHeader title="Eventos">
        <Segmented<Filter>
          label="Gravedad" value={filter} onChange={setFilter}
          options={[
            { value: 'all', label: `Todos (${events.length})` }, { value: 'critical', label: `Críticos (${count('critical')})` },
            { value: 'warning', label: `Advertencias (${count('warning')})` }, { value: 'info', label: `Información (${count('info')})` },
          ]}
        />
      </PageHeader>
      {error && <LoadError title="No se pudieron cargar los eventos" error={error} onRetry={onRetry} />}
      {!items && !error && <Loading />}
      {items && <EventLog events={filter === 'all' ? events : events.filter(event => event.severity === filter)} />}
      <p className="text-muted-foreground">Se muestran los 200 más recientes de este UPS.</p>
    </>
  );
}
