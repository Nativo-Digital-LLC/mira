import { getUpsList } from './db';
import { getSnapshots } from './monitor';
import { isOnBattery, parseNumber } from './types';

const GAUGES: [metric: string, variable: string, help: string][] = [
  ['mira_battery_charge_percent', 'BCHARGE', 'Battery charge'],
  ['mira_battery_runtime_minutes', 'TIMELEFT', 'Estimated battery runtime'],
  ['mira_battery_voltage_volts', 'BATTV', 'Battery voltage'],
  ['mira_load_percent', 'LOADPCT', 'Load over nominal capacity'],
  ['mira_line_voltage_volts', 'LINEV', 'Input voltage'],
];

/** Renders the live UPS readings in the Prometheus text format. Stale readings are left out. */
export function renderMetrics(): string {
  const names = new Map(getUpsList().map(ups => [ups.id, ups.name]));
  const samples = getSnapshots().map(snapshot => {
    const name = (names.get(snapshot.upsId) ?? '').replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n');
    return { snapshot, labels: `{ups_id="${snapshot.upsId}",ups="${name}"}` };
  });
  const render = (metric: string, help: string, read: (item: typeof samples[number]['snapshot']) => number | null) => {
    const lines = samples.map(({ snapshot, labels }) => ({ labels, value: read(snapshot) }))
      .filter(({ value }) => value !== null).map(({ labels, value }) => `${metric}${labels} ${value}`);
    return [`# HELP ${metric} ${help}`, `# TYPE ${metric} gauge`, ...lines];
  };
  return [
    ...render('mira_ups_connected', '1 while the UPS can be read', item => Number(item.connected)),
    ...render('mira_ups_on_battery', '1 while running on battery', item => (item.connected && item.data ? Number(isOnBattery(item.data)) : null)),
    ...GAUGES.flatMap(([metric, variable, help]) =>
      render(metric, help, item => (item.connected ? parseNumber(item.data?.[variable]) : null))),
  ].join('\n') + '\n';
}
