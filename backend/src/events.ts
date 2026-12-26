import { saveEvent, type EventSeverity, type UPSEvent } from './db';
import { bestEffort } from './instrument';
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

/** Records an event, sends it to connected clients and queues its alerts. Never throws: a full disk must not stop a shutdown. */
export function emitEvent({ upsId, alert = true, subject, ...fields }: EventInput): UPSEvent {
  const timestamp = Date.now();
  // The negative id marks an event that could not be stored, and is still unique for clients
  let event: UPSEvent = { id: -timestamp, ups_id: upsId, timestamp, ...fields };
  bestEffort('Eventos', () => { event = saveEvent({ ups_id: upsId, timestamp, ...fields }); });
  console.log(`[EVENT][UPS ${upsId}][${event.severity.toUpperCase()}] ${event.type}: ${event.description}`);
  bestEffort('Tiempo real', () => listener(event));
  if (alert) bestEffort('Alertas', () => notify(event, subject));
  return event;
}
