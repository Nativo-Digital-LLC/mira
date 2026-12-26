import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiGet, getErrorMessage } from '../lib/api';
import { mergeNewest, type HistoryEntry, type Ups, type UPSEvent, type UpsSnapshot } from '../lib/ups';

const RECONNECT_MS = 3_000;
/** The server sends something at least every 10 s */
const SILENCE_MS = 25_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_EVENTS = 200;
const SELECTED_KEY = 'ups_selected';

type LiveMessage =
  | { type: 'heartbeat' }
  | { type: 'snapshots'; data: UpsSnapshot[] }
  | { type: 'status'; data: UpsSnapshot }
  | { type: 'history_update'; data: HistoryEntry }
  | { type: 'event'; data: UPSEvent };

function getSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return import.meta.env.VITE_WS_URL || `${protocol}://${window.location.host}/ws`;
}

/** A list that is loading (`items` is null), loaded, or could not be loaded. */
export interface Resource<T> {
  items: T[] | null;
  error: string | null;
}

export interface LiveUps {
  upsList: Ups[] | null;
  upsListError: string | null;
  selected: Ups | null;
  select: (id: number) => void;
  /** Loads the list of UPS units again */
  reload: () => Promise<void>;
  /** Loads the history and events again */
  refresh: () => void;
  /** Null until the first connection attempt settles */
  isServerReachable: boolean | null;
  snapshots: Record<number, UpsSnapshot>;
  snapshot: UpsSnapshot | null;
  history: Resource<HistoryEntry>;
  events: Resource<UPSEvent>;
}

const NOTHING = { items: null, error: null };

/** Loads a list of the selected UPS and adds the updates that arrive meanwhile and later. */
function useUpsRecords<T extends { ups_id: number; timestamp: number }>(path: string | null, attempt: number, getKey: (item: T) => number) {
  const [state, setState] = useState<{ path: string; early: T[] } & Resource<T> | null>(null);
  useEffect(() => {
    if (!path || !attempt) return;
    let isStale = false;
    // What is already on screen stays there while it is loaded again
    const update = (change: (previous: { early: T[] } & Resource<T>) => Resource<T>) => {
      if (!isStale) setState(previous => ({ path, early: [], ...change(previous?.path === path ? previous : { ...NOTHING, early: [] }) }));
    };
    apiGet<T[]>(path).then(
      items => update(({ early }) => ({ items: mergeNewest(items, early, getKey), error: null })),
      error => update(({ items }) => ({ items, error: getErrorMessage(error) })),
    );
    return () => { isStale = true; };
  }, [path, attempt, getKey]);

  const add = useCallback((item: T) => {
    if (!path?.includes(`ups=${item.ups_id}&`)) return;
    setState(previous => {
      const current = previous?.path === path ? previous : { path, early: [], ...NOTHING };
      return { ...current, early: [item, ...current.early].slice(0, MAX_EVENTS), items: current.items && mergeNewest(current.items, [item], getKey) };
    });
  }, [path, getKey]);
  const isCurrent = state?.path === path;
  return { items: isCurrent && state ? state.items : null, error: isCurrent && state ? state.error : null, add };
}

const getEventKey = (event: UPSEvent) => event.id;
const getHistoryKey = (entry: HistoryEntry) => entry.timestamp;

/** Keeps the readings, history and events of the selected UPS up to date. */
export function useLiveUps(token: string): LiveUps {
  const [upsList, setUpsList] = useState<Ups[] | null>(null);
  const [upsListError, setUpsListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState(() => Number(localStorage.getItem(SELECTED_KEY)));
  const [snapshots, setSnapshots] = useState<Record<number, UpsSnapshot>>({});
  const [isServerReachable, setServerReachable] = useState<boolean | null>(null);
  // Counts the loads: each reconnection may have missed updates. Zero until the first connection settles
  const [attempt, setAttempt] = useState(0);
  const selected = upsList?.find(ups => ups.id === selectedId) ?? upsList?.[0] ?? null;
  const query = selected && `ups=${selected.id}&`;
  const history = useUpsRecords<HistoryEntry>(query && `/api/history?${query}hours=24`, attempt, getHistoryKey);
  const events = useUpsRecords<UPSEvent>(query && `/api/events?${query}limit=${MAX_EVENTS}`, attempt, getEventKey);

  const reload = useCallback(() => apiGet<Ups[]>('/api/ups').then(
    list => { setUpsListError(null); setUpsList(list); },
    error => setUpsListError(getErrorMessage(error)),
  ), []);
  const refresh = useCallback(() => setAttempt(count => count + 1), []);

  const select = useCallback((id: number) => {
    localStorage.setItem(SELECTED_KEY, String(id));
    setSelectedId(id);
  }, []);

  const handlersRef = useRef({ addEvent: events.add, addHistory: history.add });
  useEffect(() => { handlersRef.current = { addEvent: events.add, addHistory: history.add }; }, [events.add, history.add]);

  useEffect(() => {
    let socket: WebSocket;
    let retryTimer: ReturnType<typeof setTimeout>;
    let silenceTimer: ReturnType<typeof setTimeout>;

    const handleMessage = (message: LiveMessage) => {
      if (message.type === 'snapshots') {
        setSnapshots(Object.fromEntries(message.data.map(item => [item.upsId, item])));
        void reload(); // Sent on connection, and whenever a UPS is added, edited or disabled
      } else if (message.type === 'status') {
        setSnapshots(previous => ({ ...previous, [message.data.upsId]: message.data }));
      } else if (message.type === 'event') handlersRef.current.addEvent(message.data);
      else if (message.type === 'history_update') handlersRef.current.addHistory(message.data);
    };

    // Closing a dead connection can take minutes, so its events are dropped instead of waited for
    const disconnect = () => {
      clearTimeout(silenceTimer);
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
    };
    const handleLoss = () => {
      disconnect();
      setServerReachable(false);
      setAttempt(count => count || 1);
      // Ends the session if the token was the reason; otherwise keeps retrying
      apiGet('/api/auth/me').catch(() => undefined);
      retryTimer = setTimeout(connect, RECONNECT_MS);
    };
    const expectMessage = () => {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(handleLoss, SILENCE_MS);
    };
    function connect() {
      // The token goes as a subprotocol so that it never shows up in proxy logs
      socket = new WebSocket(getSocketUrl(), ['mira', token]);
      socket.onopen = () => {
        setServerReachable(true);
        refresh();
      };
      socket.onmessage = event => {
        expectMessage();
        handleMessage(JSON.parse(event.data));
      };
      socket.onclose = handleLoss;
      expectMessage();
    }
    connect();
    return () => {
      clearTimeout(retryTimer);
      disconnect();
    };
  }, [token, reload, refresh]);

  // Without live updates the list has to be asked for
  useEffect(() => { if (isServerReachable === false) void reload(); }, [isServerReachable, reload]);

  return {
    upsList, upsListError, selected, select, reload, refresh, isServerReachable, snapshots,
    snapshot: selected?.enabled ? snapshots[selected.id] ?? null : null,
    history: useMemo(() => {
      const since = (history.items?.[0]?.timestamp ?? 0) - DAY_MS;
      return { items: history.items?.filter(entry => entry.timestamp >= since).reverse() ?? null, error: history.error };
    }, [history.items, history.error]),
    events: { items: events.items?.slice(0, MAX_EVENTS) ?? null, error: events.error },
  };
}
