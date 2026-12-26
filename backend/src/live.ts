import type { IncomingMessage, Server } from 'http';
import { WebSocketServer, type WebSocket } from 'ws';
import { getSessionUser } from './auth';
import { onEvent } from './events';
import { getSnapshots, onMonitorMessage } from './monitor';

const HEARTBEAT_MS = 30_000;
const PROTOCOL = 'mira';

interface Session {
  token: string;
  alive: boolean;
}

/** The token travels as a subprotocol, because URLs end up in proxy logs. */
function readToken(req: IncomingMessage): string {
  const [protocol, token] = (req.headers['sec-websocket-protocol'] ?? '').split(',').map(part => part.trim());
  return protocol === PROTOCOL ? token ?? '' : '';
}

/** Serves live readings and events over WebSocket to authenticated clients. */
export function attachLiveUpdates(server: Server): void {
  const sessions = new Map<WebSocket, Session>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, handleProtocols: () => PROTOCOL });

  server.on('upgrade', (req, socket, head) => {
    const token = readToken(req);
    if (!token || !getSessionUser(token)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
      sessions.set(ws, { token, alive: true });
      ws.on('error', () => ws.terminate());
      ws.on('close', () => sessions.delete(ws));
      ws.on('pong', () => { sessions.get(ws)!.alive = true; });
      ws.send(JSON.stringify({ type: 'snapshots', data: getSnapshots() }));
    });
  });

  // Drops dead clients, and those whose session expired or was revoked
  const heartbeat = setInterval(() => {
    for (const [ws, session] of sessions) {
      if (!session.alive) ws.terminate();
      else if (!getSessionUser(session.token)) ws.close(4001, 'Unauthorized');
      session.alive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  server.on('close', () => clearInterval(heartbeat));

  const broadcast = (message: object) => {
    const text = JSON.stringify(message);
    for (const ws of sessions.keys()) if (ws.readyState === ws.OPEN) ws.send(text);
  };
  onEvent(event => broadcast({ type: 'event', data: event }));
  onMonitorMessage(broadcast);
}
