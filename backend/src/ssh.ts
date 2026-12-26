import crypto from 'crypto';
import net from 'net';
import { Client, utils, type ConnectConfig } from 'ssh2';
import { setNodeHostKey, type SwarmNode } from './db';
import { errorMessage } from './instrument';

const COMMAND_TIMEOUT_MS = 30_000;

/** Returns why a private key cannot be used, or null when it is valid. */
export function findPrivateKeyProblem(key: string): string | null {
  const parsed = utils.parseKey(key);
  if (!(parsed instanceof Error)) return null;
  return /encrypted/i.test(parsed.message)
    ? 'La clave privada tiene contraseña; usa una sin contraseña'
    : 'La clave privada no es válida';
}

/** True for commands that end with the machine going down, which also drops the SSH session. */
export function isPowerCommand(command: string): boolean {
  return /\b(shutdown|poweroff|halt|reboot)\b|\binit\s+[06]\b/.test(command);
}

interface ExecOptions {
  /** Treat a dropped connection as success once the command was accepted */
  allowDisconnect?: boolean;
}

/**
 * Runs a command on a node over SSH and resolves with its output.
 * The host key is trusted on first use and required to match afterwards.
 */
export function execCommand(node: SwarmNode, command: string, options: ExecOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let output = '';
    let accepted = false;
    let hostKey = '';
    let hostKeyChanged = false;

    const finish = (settle: () => void) => {
      clearTimeout(timer);
      conn.end();
      settle();
    };
    const fail = (err: Error) => finish(() => {
      if (accepted && options.allowDisconnect) resolve(output.trim());
      else if (hostKeyChanged) reject(new Error('La identidad SSH del equipo cambió. Si fue intencional, olvida su huella en Configuración'));
      else reject(err);
    });
    const timer = setTimeout(() => fail(new Error('Tiempo de espera SSH agotado')), COMMAND_TIMEOUT_MS);

    const connectConfig: ConnectConfig = {
      host: node.host,
      port: node.port || 22,
      username: node.user,
      ...(node.private_key ? { privateKey: node.private_key } : { password: node.password ?? '' }),
      readyTimeout: 10_000,
      hostVerifier: (key: Buffer) => {
        hostKey = crypto.createHash('sha256').update(key).digest('base64');
        hostKeyChanged = !!node.host_key && node.host_key !== hostKey;
        return !hostKeyChanged;
      },
    };

    conn.on('error', fail);
    conn.on('close', () => fail(new Error('Conexión SSH cerrada')));
    conn.on('ready', () => {
      if (!node.host_key) setNodeHostKey(node.id, hostKey);
      conn.exec(command, (err, stream) => {
        if (err) return fail(err);
        accepted = true;
        stream.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        stream.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        // A code is only missing when the session ended before the command reported one
        stream.on('close', (code: number | null | undefined) => {
          if (code === 0) finish(() => resolve(output.trim()));
          else if (code == null) fail(new Error('La sesión SSH terminó sin código de salida'));
          else finish(() => reject(new Error(`El comando terminó con código ${code}: ${output.trim().slice(0, 300)}`)));
        });
      });
    });

    try {
      conn.connect(connectConfig);
    } catch (err) {
      fail(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/** Checks that a node accepts the stored credentials. */
export async function testConnection(node: SwarmNode): Promise<{ ok: boolean; message: string }> {
  try {
    await execCommand(node, 'true');
    return { ok: true, message: 'Conexión SSH exitosa' };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}

/** True when the node's SSH port accepts connections. */
export function isReachable(node: SwarmNode, timeoutMs = 3_000): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ host: node.host, port: node.port || 22 });
    const finish = (reachable: boolean) => {
      socket.destroy();
      resolve(reachable);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
  });
}
