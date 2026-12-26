import dgram from 'dgram';
import { timing } from './config';
import { getNodes, getSetting, setNodeShutdownAt, type SwarmNode } from './db';
import { emitEvent } from './events';
import { errorMessage, reportError } from './instrument';
import { probeNode } from './ssh';
import { parseNumber, type UpsStatus } from './types';

const MAX_WAKE_TRIES = 10;

interface WakeState {
  tries: number;
  nextAt: number;
  busy: boolean;
  /** False until the node was seen off: one that is still shutting down looks alive */
  wasDown: boolean;
}

const wakeState = new Map<number, WakeState>();

function getState(nodeId: number): WakeState {
  const state = wakeState.get(nodeId) ?? { tries: 0, nextAt: 0, busy: false, wasDown: false };
  wakeState.set(nodeId, state);
  return state;
}

/** Records that a node was confirmed to be off during the outage. */
export function markNodeDown(nodeId: number): void {
  getState(nodeId).wasDown = true;
}

/** Builds a Wake-on-LAN magic packet. */
export function buildMagicPacket(mac: string): Buffer {
  const address = Buffer.from(mac.replace(/[^0-9a-f]/gi, ''), 'hex');
  if (address.length !== 6) throw new Error('Dirección MAC no válida');
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => address)]);
}

/** Sends a Wake-on-LAN packet to a node. */
export function sendWake(node: SwarmNode): Promise<void> {
  const packet = buildMagicPacket(node.mac ?? '');
  const target = getSetting('wol_broadcast') || '255.255.255.255';
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const finish = (err?: Error | null) => {
      socket.close();
      if (err) reject(err);
      else resolve();
    };
    socket.once('error', finish);
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 9, target, finish);
    });
  });
}

async function wakeNode(node: SwarmNode, state: WakeState): Promise<void> {
  const event = { upsId: node.ups_id, type: 'NODE_WAKE', subject: node.id, value: node.host };
  const settled = () => {
    setNodeShutdownAt(node.id, null);
    wakeState.delete(node.id);
  };
  if ((await probeNode(node)) === 'up') {
    if (state.wasDown) {
      emitEvent({ ...event, severity: 'info', description: `${node.name} está encendido de nuevo` });
      return settled();
    }
    if (Date.now() - node.shutdown_at! > timing.slowShutdown) return settled(); // It never went down
    state.nextAt = performance.now() + timing.wakeInterval;
    return;
  }
  state.wasDown = true;
  if (state.tries >= MAX_WAKE_TRIES) {
    emitEvent({ ...event, severity: 'warning', description: `${node.name} no respondió al encendido remoto` });
    return settled();
  }
  state.tries++;
  state.nextAt = performance.now() + timing.wakeInterval;
  await sendWake(node);
  if (state.tries === 1) emitEvent({ ...event, severity: 'info', description: `Encendiendo ${node.name} por red` });
}

/** Wakes the nodes Mira shut down, once mains power is back and the battery has recovered enough. */
export function wakeNodesAfterOutage(upsId: number, status: UpsStatus): void {
  const pending = getNodes().filter(node => node.ups_id === upsId && node.shutdown_at !== null);
  const charge = parseNumber(status.BCHARGE);
  if (charge !== null && charge < Number(getSetting('wol_min_charge', '50'))) return;
  for (const node of pending) {
    // A node still going down would ignore the packet, or look alive when it is not
    if (Date.now() - node.shutdown_at! < timing.wakeSettle) continue;
    if (!node.mac) {
      setNodeShutdownAt(node.id, null);
      continue;
    }
    const state = getState(node.id);
    if (state.busy || performance.now() < state.nextAt) continue;
    state.busy = true;
    wakeNode(node, state)
      .catch(err => reportError('Encendido remoto', errorMessage(err)))
      .finally(() => { state.busy = false; });
  }
}

/** Drops the pending wake attempts of a UPS when its power goes out again. */
export function resetWakeAttempts(upsId: number): void {
  for (const node of getNodes()) if (node.ups_id === upsId) wakeState.delete(node.id);
}
