import dgram from 'dgram';
import { timing } from './config';
import { getNodes, getSetting, setNodeShutdownAt, type SwarmNode } from './db';
import { emitEvent } from './events';
import { errorMessage, reportError } from './instrument';
import { isReachable } from './ssh';
import { parseNumber, type UpsStatus } from './types';

const MAX_WAKE_TRIES = 10;
const wakeState = new Map<number, { tries: number; nextAt: number; busy: boolean }>();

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

async function wakeNode(node: SwarmNode, state: { tries: number; nextAt: number }): Promise<void> {
  const event = { upsId: node.ups_id, type: 'NODE_WAKE', subject: node.id, value: node.host };
  const settled = () => {
    setNodeShutdownAt(node.id, null);
    wakeState.delete(node.id);
  };
  if (await isReachable(node)) {
    emitEvent({ ...event, severity: 'info', description: `${node.name} está encendido de nuevo` });
    return settled();
  }
  if (state.tries >= MAX_WAKE_TRIES) {
    emitEvent({ ...event, severity: 'warning', description: `${node.name} no respondió al encendido remoto` });
    return settled();
  }
  state.tries++;
  state.nextAt = Date.now() + timing.wakeInterval;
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
    const state = wakeState.get(node.id) ?? { tries: 0, nextAt: 0, busy: false };
    wakeState.set(node.id, state);
    if (state.busy || Date.now() < state.nextAt) continue;
    state.busy = true;
    wakeNode(node, state)
      .catch(err => reportError('Encendido remoto', errorMessage(err)))
      .finally(() => { state.busy = false; });
  }
}

/** Drops pending wake attempts when the power goes out again. */
export function resetWakeAttempts(): void {
  wakeState.clear();
}
