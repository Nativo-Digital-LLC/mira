import crypto from 'crypto';
import net from 'net';
import { Client, utils, type ConnectConfig } from 'ssh2';
import { getNode, setNodeHostKey, type SwarmNode } from './db';
import { bestEffort, errorMessage } from './instrument';

const POWER_COMMAND_TIMEOUT_MS = 30_000;

/** The command was started, but did not finish in time. It may still be running, so it must not be repeated. */
export class CommandTimeoutError extends Error {}

/** Returns why a private key cannot be used, or null when it is valid. */
export function findPrivateKeyProblem(key: string): string | null {
  const parsed = utils.parseKey(key);
  if (!(parsed instanceof Error)) return null;
  return /encrypted/i.test(parsed.message)
    ? 'La clave privada tiene contraseña; usa una sin contraseña'
    : 'La clave privada no es válida';
}

// What may come before the program: subshells, `sh -c "`, variables, and wrappers with their options
const COMMAND_PREFIX = /^[\s({]*(?:(?:\S*\/)?(?:ba|da|z)?sh\s+-\w*c\s+)?["']?(?:\w+=\S*\s+)*(?:(?:\S*\/)?(?:sudo|doas|nohup|exec|env)\s+(?:-[ugpC]\s+\S+\s+|-\S+\s+|\w+=\S*\s+)*)*/;
const POWER_PROGRAM = /^(?:\S*\/)?(?:(?:shutdown(?!\s+-c\b)|poweroff|halt|reboot)(?![\w.-])|(?:tel)?init\s+[06]\b|systemctl\s+(?:-\S+\s+)*(?:poweroff|halt|reboot)\b|esxcli\s+system\s+shutdown\b)/;

/**
 * True for commands that end with the machine going down, which also drops the SSH session.
 * Looks at the programs being run, not at the words: `qm shutdown 100` only stops a virtual machine.
 */
export function isPowerCommand(command: string): boolean {
  return command.split(/&&|\|\||[;&|\n]/).some(part => POWER_PROGRAM.test(part.replace(COMMAND_PREFIX, '')));
}

interface ExecOptions {
  /** Treat a dropped connection as success once the command was accepted */
  allowDisconnect?: boolean;
  timeoutMs?: number;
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
    const timer = setTimeout(
      () => fail(accepted ? new CommandTimeoutError('El comando no terminó a tiempo') : new Error('Tiempo de espera SSH agotado')),
      options.timeoutMs ?? POWER_COMMAND_TIMEOUT_MS,
    );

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
      if (!node.host_key) bestEffort('Huella SSH', () => setNodeHostKey(node.id, hostKey));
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

/** Formats a stored host key like `ssh-keygen -l` does, so that both can be compared. */
export function formatFingerprint(hostKey: string): string {
  return `SHA256:${hostKey.replace(/=+$/, '')}`;
}

/** Checks that a node accepts the stored credentials. */
export async function testConnection(node: SwarmNode): Promise<{ ok: boolean; message: string }> {
  try {
    await execCommand(node, 'true');
    const fingerprint = getNode(node.id)?.host_key;
    return { ok: true, message: `Conexión SSH exitosa. Huella del equipo: ${fingerprint ? formatFingerprint(fingerprint) : 'desconocida'}` };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}

/** `refused`: the machine answers, but SSH is closed. `unknown`: its name could not be resolved. */
export type NodeState = 'up' | 'refused' | 'silent' | 'unknown';

/** Checks once whether a node is running, by connecting to its SSH port. */
export function probeNode(node: SwarmNode, timeoutMs = 3_000): Promise<NodeState> {
  return new Promise(resolve => {
    const socket = net.connect({ host: node.host, port: node.port || 22 });
    const finish = (state: NodeState) => {
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(timeoutMs, () => finish('silent'));
    socket.on('connect', () => finish('up'));
    socket.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED' || err.code === 'ECONNRESET') finish('refused');
      else finish(err.syscall === 'getaddrinfo' ? 'unknown' : 'silent');
    });
  });
}
