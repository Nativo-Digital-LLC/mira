import { Segmented } from 'antd';
import { useState } from 'react';
import { PageHeader } from '../components/Card';
import { EventLog } from '../components/EventLog';
import type { EventSeverity, UPSEvent } from '../lib/ups';

type Filter = 'all' | EventSeverity;

/** Latest events, filterable by severity. */
export function EventsPage({ events }: { events: UPSEvent[] }) {
  const [filter, setFilter] = useState<Filter>('all');
  const count = (severity: EventSeverity) => events.filter(event => event.severity === severity).length;
  return (
    <>
      <PageHeader title="Eventos" description="Los 200 más recientes de este UPS" />
      <div className="overflow-x-auto">
        <Segmented<Filter>
          value={filter} onChange={setFilter}
          options={[
            { value: 'all', label: `Todos (${events.length})` }, { value: 'critical', label: `Críticos (${count('critical')})` },
            { value: 'warning', label: `Advertencias (${count('warning')})` }, { value: 'info', label: `Información (${count('info')})` },
          ]}
        />
      </div>
      <EventLog events={filter === 'all' ? events : events.filter(event => event.severity === filter)} />
    </>
  );
}
