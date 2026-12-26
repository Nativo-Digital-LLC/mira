import { saveEvent, type EventSeverity, type UPSEvent } from './db';
import { reportError } from './instrument';
import { notify } from './notifications';

interface EventInput {
  upsId: number;
  type: string;
  severity: EventSeverity;
  description: string;
  value?: string;
  /** Set to false to record the event without alerting */
  alert?: boolean;
  /** Distinguishes subjects (e.g. nodes) so one cooldown does not silence the others */
  subject?: string | number;
}

type EventListener = (event: UPSEvent) => void;
let listener: EventListener = () => {};

/** Registers who pushes new events to connected clients. */
export function onEvent(callback: EventListener): void {
  listener = callback;
}

/** Records an event, sends it to connected clients and queues its alerts. */
export function emitEvent({ upsId, alert = true, subject, ...fields }: EventInput): UPSEvent {
  const event = saveEvent({ ups_id: upsId, timestamp: Date.now(), ...fields });
  console.log(`[EVENT][UPS ${upsId}][${event.severity.toUpperCase()}] ${event.type}: ${event.description}`);
  listener(event);
  if (alert) {
    try {
      notify(event, subject);
    } catch (err) {
      reportError('Alertas', err); // A failing alert must never stop the monitoring
    }
  }
  return event;
}
