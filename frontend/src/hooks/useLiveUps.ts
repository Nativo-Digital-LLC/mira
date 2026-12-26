import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet } from '../lib/api';
import type { HistoryEntry, Ups, UPSEvent, UpsSnapshot } from '../lib/ups';

const RECONNECT_MS = 3_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_EVENTS = 200;
const SELECTED_KEY = 'ups_selected';

type LiveMessage =
  | { type: 'snapshots'; data: UpsSnapshot[] }
  | { type: 'status'; data: UpsSnapshot }
  | { type: 'history_update'; data: HistoryEntry }
  | { type: 'event'; data: UPSEvent };

function getSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return import.meta.env.VITE_WS_URL || `${protocol}://${window.location.host}/ws`;
}

export interface LiveUps {
  upsList: Ups[] | null;
  selected: Ups | null;
  select: (id: number) => void;
  reload: () => Promise<void>;
  /** Null until the first connection attempt settles */
  isServerReachable: boolean | null;
  snapshot: UpsSnapshot | null;
  history: HistoryEntry[];
  events: UPSEvent[];
}

/** Keeps the readings, history and events of the selected UPS up to date. */
export function useLiveUps(token: string): LiveUps {
  const [upsList, setUpsList] = useState<Ups[] | null>(null);
  const [selectedId, setSelectedId] = useState(() => Number(localStorage.getItem(SELECTED_KEY)));
  const [snapshots, setSnapshots] = useState<Record<number, UpsSnapshot>>({});
  const [isServerReachable, setServerReachable] = useState<boolean | null>(null);
  const [connectionCount, setConnectionCount] = useState(0);
  const [records, setRecords] = useState<{ upsId: number; history: HistoryEntry[]; events: UPSEvent[] } | null>(null);
  const selected = upsList?.find(ups => ups.id === selectedId) ?? upsList?.[0] ?? null;
  const currentId = selected?.id;
  const currentIdRef = useRef(currentId);
  useEffect(() => { currentIdRef.current = currentId; }, [currentId]);

  const reload = useCallback(() => apiGet<Ups[]>('/api/ups').then(setUpsList, () => undefined), []);

  const select = useCallback((id: number) => {
    localStorage.setItem(SELECTED_KEY, String(id));
    setSelectedId(id);
  }, []);

  useEffect(() => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let isClosed = false;

    const handleMessage = (message: LiveMessage) => {
      if (message.type === 'snapshots') {
        setSnapshots(Object.fromEntries(message.data.map(item => [item.upsId, item])));
      } else if (message.type === 'status') {
        setSnapshots(previous => ({ ...previous, [message.data.upsId]: message.data }));
      } else if (message.data.ups_id === currentIdRef.current) {
        setRecords(previous => {
          if (previous?.upsId !== message.data.ups_id) return previous;
          if (message.type === 'event') return { ...previous, events: [message.data, ...previous.events].slice(0, MAX_EVENTS) };
          const since = message.data.timestamp - DAY_MS;
          return { ...previous, history: [...previous.history.filter(entry => entry.timestamp >= since), message.data] };
        });
      }
    };

    const connect = () => {
      // The token goes as a subprotocol so that it never shows up in proxy logs
      socket = new WebSocket(getSocketUrl(), ['mira', token]);
      socket.onopen = () => {
        setServerReachable(true);
        setConnectionCount(count => count + 1);
      };
      socket.onmessage = event => handleMessage(JSON.parse(event.data));
      socket.onclose = () => {
        if (isClosed) return;
        setServerReachable(false);
        // Ends the session if the token was the reason; otherwise keeps retrying
        apiGet('/api/auth/me').catch(() => undefined);
        timer = setTimeout(connect, RECONNECT_MS);
      };
    };
    connect();
    return () => {
      isClosed = true;
      clearTimeout(timer);
      socket.close();
    };
  }, [token]);

  // Each reconnection may have missed updates, so everything is loaded again
  useEffect(() => { void reload(); }, [reload, connectionCount]);

  useEffect(() => {
    if (!currentId) return;
    let isStale = false;
    Promise.all([
      apiGet<HistoryEntry[]>(`/api/history?ups=${currentId}&hours=24`),
      apiGet<UPSEvent[]>(`/api/events?ups=${currentId}&limit=${MAX_EVENTS}`),
    ]).then(([history, events]) => {
      if (!isStale) setRecords({ upsId: currentId, history, events });
    }, () => undefined); // The connection banner already reports the failure
    return () => { isStale = true; };
  }, [currentId, connectionCount]);

  const isCurrent = records?.upsId === currentId;
  return {
    upsList, selected, select, reload, isServerReachable,
    snapshot: currentId ? snapshots[currentId] ?? null : null,
    history: isCurrent && records ? records.history : [],
    events: isCurrent && records ? records.events : [],
  };
}
