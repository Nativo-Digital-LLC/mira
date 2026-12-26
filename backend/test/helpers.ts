import http from 'http';
import net, { type AddressInfo } from 'net';
import { Server, utils } from 'ssh2';
import type { NodeInput, UpsInput } from '../src/db';

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Polls until the condition holds, or fails after `timeoutMs`. */
export async function waitFor(condition: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Condition not met: ${condition}`);
    await sleep(10);
  }
}

const listen = async (server: net.Server) => {
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  return (server.address() as AddressInfo).port;
};

export const ONLINE = {
  STATUS: 'ONLINE', LINEV: '120.0 Volts', LOADPCT: '20.0 Percent', BCHARGE: '100.0 Percent',
  TIMELEFT: '40.0 Minutes', BATTV: '27.0 Volts', LOTRANS: '88.0 Volts', HITRANS: '139.0 Volts', NUMXFERS: '0', SELFTEST: 'NO',
};

/** Fake apcupsd NIS server. `mode` selects how it answers. */
export async function startFakeApcupsd() {
  const fake = { status: { ...ONLINE } as Record<string, string>, mode: 'ok' as 'ok' | 'close' | 'reset' | 'hang', port: 0 };
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    socket.on('data', () => {
      if (fake.mode === 'reset') return socket.resetAndDestroy();
      if (fake.mode === 'close') return socket.end(Buffer.from([0, 9, 65]));
      if (fake.mode === 'hang') return;
      for (const [key, value] of Object.entries(fake.status)) {
        const line = Buffer.from(`${key.padEnd(9)}: ${value}\n`);
        socket.write(Buffer.concat([Buffer.from([line.length >> 8, line.length & 255]), line]));
      }
      socket.write(Buffer.from([0, 0]));
    });
  });
  fake.port = await listen(server);
  return fake;
}

/** Fake NUT server that always sends the given answer. */
export async function startFakeNut(answer: string) {
  const fake = { received: '', port: 0 };
  fake.port = await listen(net.createServer(socket => {
    socket.on('error', () => {});
    socket.on('data', data => { fake.received += data; if (fake.received.includes('LIST VAR')) socket.write(answer); });
  }));
  return fake;
}

// Not ed25519: ssh2 generates a malformed key about 3 times in 1000
const hostKey = () => utils.generateKeyPairSync('ecdsa', { bits: 256 }).private;

interface FakeNodeOptions {
  log?: string[];
  name?: string;
  /** Keep running after a shutdown command */
  ignoreShutdown?: boolean;
}

/** Fake SSH machine. A command containing "shutdown" drops the session and turns it off. */
export async function startFakeNode({ log = [], name = 'node', ignoreShutdown = false }: FakeNodeOptions = {}) {
  const machine = { commands: [] as string[], refuseLogins: 0, exitCode: 0, delayMs: 0, port: 0, turnOff: () => {} };
  const server = new Server({ hostKeys: [hostKey()] }, client => {
    client.on('error', () => {});
    client.on('authentication', auth => {
      if (machine.refuseLogins > 0) { machine.refuseLogins--; client.end(); return; }
      if (auth.method === 'password' && auth.password === 'secret') auth.accept();
      else auth.reject(['password']);
    });
    client.on('ready', () => client.on('session', accept => accept().on('exec', (acceptExec, _reject, info) => {
      machine.commands.push(info.command);
      log.push(`${name}:${info.command}`);
      const stream = acceptExec();
      if (/^shutdown/.test(info.command) && !ignoreShutdown) {
        server.close();
        client.end();
        return;
      }
      setTimeout(() => { stream.exit(machine.exitCode); stream.end(); }, machine.delayMs);
    })));
  });
  machine.turnOff = () => { server.close(); };
  machine.port = await listen(server as unknown as net.Server);
  return machine;
}

/** Fake Resend API. */
export async function startFakeMail() {
  const mail = { sent: [] as { subject: string; html: string; to: string[] }[], status: 200, port: 0 };
  mail.port = await listen(http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; }).on('end', () => {
      if (mail.status === 200) mail.sent.push(JSON.parse(body));
      res.writeHead(mail.status, { 'content-type': 'application/json' });
      res.end(mail.status === 200 ? '{"id":"1"}' : `{"statusCode":${mail.status},"name":"application_error","message":"domain not verified"}`);
    });
  }));
  return mail;
}

export const upsInput = (overrides: Partial<UpsInput> = {}): UpsInput => ({
  name: 'Test', kind: 'apcupsd', host: '127.0.0.1', port: 1, ups_name: null, username: null, enabled: 1, ...overrides,
});

export const nodeInput = (overrides: Partial<NodeInput> = {}): NodeInput => ({
  ups_id: 1, name: 'node', host: '127.0.0.1', port: 22, user: 'root', password: 'secret',
  shutdown_cmd: 'shutdown -h now', node_order: 1, enabled: 1, ...overrides,
});
