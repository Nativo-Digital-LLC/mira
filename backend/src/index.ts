import './instrument';
import http from 'http';
import { createApp } from './app';
import { announceSetupCode } from './auth';
import { config } from './config';
import { rollUpAndPrune, syncEnvUps } from './db';
import { reportError } from './instrument';
import { attachLiveUpdates } from './live';
import { startMonitors, stopMonitors } from './monitor';
import { startNotificationWorker } from './notifications';

const MAINTENANCE_INTERVAL_MS = 60 * 60_000;

function runMaintenance(): void {
  try {
    rollUpAndPrune();
  } catch (err) {
    reportError('Mantenimiento', err);
  }
}

syncEnvUps(config.upsHost, config.upsPort);
runMaintenance();
setInterval(runMaintenance, MAINTENANCE_INTERVAL_MS);

const server = http.createServer(createApp());
attachLiveUpdates(server);
startMonitors();
startNotificationWorker();
server.listen(config.port, () => {
  console.log(`[Mira] Escuchando en el puerto ${config.port}`);
  announceSetupCode();
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    stopMonitors();
    process.exit(0);
  });
}
