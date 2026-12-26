import { useId, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog, type Confirmation } from '../../components/ConfirmDialog';
import { TextField } from '../../components/Field';
import { LoadError, Loading, Notice } from '../../components/Notice';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import type { LiveUps } from '../../hooks/useLiveUps';
import { useShutdownConfig } from '../../hooks/useShutdownConfig';
import { apiDelete, getErrorMessage } from '../../lib/api';
import { readForm } from '../../lib/form';
import { describeAction, describeTrigger, findProblem, planPhases } from '../../lib/outagePlan';
import type { Ups } from '../../lib/ups';
import { AutomationModal } from './AutomationModal';
import { NodesTable } from './NodesTable';
import { SimulationModal } from './SimulationModal';
import type { Automation, Settings, SwarmNode } from './types';

const formatList = new Intl.ListFormat('es');

function ActionDetail({ automation, nodes }: { automation: Automation; nodes: SwarmNode[] }) {
  if (automation.action === 'command') {
    return <>Ejecuta <code className="text-sm break-all">{automation.command}</code> en {nodes.find(node => node.id === automation.node_id)?.name ?? 'el equipo de Mira'}</>;
  }
  const phases = planPhases(nodes.filter(node => node.ups_id === automation.ups_id));
  if (!phases.length) return describeAction(automation, nodes);
  return `${describeAction(automation, nodes)}: ${phases.map((phase, index) => `${index ? 'después' : 'primero'} ${formatList.format(phase.map(node => node.name))}`).join(', ')}`;
}

function Problem({ text }: { text: string | null }) {
  return text && <p className="mt-1 text-warning">{text}</p>;
}

interface AutomationTabProps {
  live: LiveUps;
  settings: Settings;
  inDocker: boolean;
  saveSettings: (updates: Settings) => Promise<boolean>;
}

/** Everything that happens on its own during and after an outage. */
export function AutomationTab({ live, settings, inDocker, saveSettings }: AutomationTabProps) {
  const switchId = useId();
  const { config, error, reload } = useShutdownConfig();
  const [editing, setEditing] = useState<Automation | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [simulating, setSimulating] = useState<Ups | null>(null);
  const upsList = live.upsList ?? [];
  const isEnabled = settings.automation_enabled === '1';

  if (error && !config) return <LoadError title="No se pudieron cargar las automatizaciones" error={error} onRetry={reload} />;
  if (!config) return <Loading />;
  const { nodes } = config;
  const automations = [...config.automations].sort((a, b) => a.ups_id - b.ups_id || a.trigger_type.localeCompare(b.trigger_type)
    || (a.trigger_type === 'time_since_outage' ? a.trigger_value - b.trigger_value : b.trigger_value - a.trigger_value));
  const activeCount = automations.filter(automation => automation.enabled).length;
  const getProblem = (automation: Automation) => findProblem(automation, {
    nodes, ups: upsList.find(ups => ups.id === automation.ups_id), snapshot: live.snapshots[automation.ups_id] ?? null,
    inDocker, waitSeconds: Number(settings.shutdown_wait_seconds),
  });
  const unprotected = upsList.filter(ups => ups.enabled && !automations.some(automation => automation.ups_id === ups.id && automation.enabled));

  const confirmDelete = (automation: Automation) => setConfirmation({
    title: '¿Eliminar la automatización?', description: `${describeTrigger(automation)}. Dejará de ejecutarse durante los cortes.`, action: 'Eliminar', isDestructive: true,
    run: () => void apiDelete(`/api/automations/${automation.id}`).then(reload, reason => { toast.error(getErrorMessage(reason)); }),
  });

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Switch id={switchId} checked={isEnabled} onCheckedChange={checked => void saveSettings({ automation_enabled: checked ? '1' : '0' })} />
          <div>
            <Label htmlFor={switchId} className="leading-normal">Ejecutar automatizaciones durante los cortes</Label>
            <p className="text-muted-foreground">{activeCount === 1 ? '1 automatización habilitada' : `${activeCount} automatizaciones habilitadas`}</p>
          </div>
        </div>
        {live.selected && <Button onClick={() => setSimulating(live.selected)}>Simular apagado de {live.selected.name}</Button>}
      </div>
      {isEnabled && unprotected.length > 0 && <Notice type="warning" title={`Mira no apagará nada si falla la luz de ${formatList.format(unprotected.map(ups => ups.name))}`}>Añade una automatización. Tener nodos no basta.</Notice>}
      {!isEnabled && automations.length > 0 && <Notice type="warning" title="Las automatizaciones están desactivadas">Ningún equipo se apagará durante un corte.</Notice>}

      <section aria-labelledby="automations-title">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="automations-title" className="text-xl font-semibold">En un corte</h2>
          <Button variant="outline" disabled={!upsList.length} onClick={() => setEditing('new')}>Añadir automatización</Button>
        </div>
        <ul className="grid gap-x-6 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
          {automations.map(automation => (
            <li key={automation.id} className={`border-t-6 pt-4 ${automation.enabled && isEnabled ? 'border-series' : 'border-series-off'}`}>
              <h3 className="figures text-2xl font-semibold">{describeTrigger(automation)}</h3>
              {upsList.length > 1 && <p className="text-muted-foreground">{upsList.find(ups => ups.id === automation.ups_id)?.name ?? '—'}</p>}
              <p className="mt-1"><ActionDetail automation={automation} nodes={nodes} /></p>
              {automation.enabled ? <Problem text={getProblem(automation)} /> : <Problem text="Deshabilitada" />}
              <div className="mt-3 flex gap-2">
                <Button variant="outline" onClick={() => setEditing(automation)}>Editar</Button>
                <Button variant="ghost" onClick={() => confirmDelete(automation)}>Eliminar</Button>
              </div>
            </li>
          ))}
          <li className="border-t-6 border-series-off pt-4">
            <h3 className="figures text-2xl font-semibold">Al volver la luz</h3>
            <p className="mt-1">Enciende los nodos que Mira apagó y tienen dirección MAC, cuando la batería llegue al {settings.wol_min_charge} %</p>
          </li>
        </ul>
      </section>

      <NodesTable nodes={nodes} live={live} onChanged={() => void reload()} />

      <section aria-labelledby="timing-title">
        <h2 id="timing-title" className="mb-4 text-xl font-semibold">Tiempos y encendido remoto</h2>
        <form className="max-w-xl space-y-5" onSubmit={event => void saveSettings(readForm(event))}>
          <TextField label="Espera máxima a que se apague cada nodo (segundos)" name="shutdown_wait_seconds" type="number" min={5} max={1800} required defaultValue={settings.shutdown_wait_seconds} />
          <TextField label="Tiempo máximo de cada comando (segundos)" name="command_timeout_seconds" type="number" min={5} max={3600} required defaultValue={settings.command_timeout_seconds} help="Para los comandos que no apagan el equipo. Al pasarse, Mira avisa y no lo repite." />
          <TextField label="Encender los nodos cuando la batería llegue a (%)" name="wol_min_charge" type="number" min={0} max={100} required defaultValue={settings.wol_min_charge} help="Solo los que Mira apagó y tienen dirección MAC." />
          <TextField label="Dirección de difusión" name="wol_broadcast" defaultValue={settings.wol_broadcast} help="En Docker usa la de tu red, por ejemplo 192.168.1.255, o la red del anfitrión. Vacía usa 255.255.255.255." />
          <Button type="submit" variant="outline">Guardar</Button>
        </form>
      </section>

      {editing && (
        <AutomationModal
          automation={editing === 'new' ? null : editing} upsList={upsList} nodes={nodes} defaultUpsId={live.selected?.id} inDocker={inDocker}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }}
        />
      )}
      {simulating && <SimulationModal ups={simulating} onClose={() => setSimulating(null)} />}
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
