import { useState } from 'react';
import { SelectField, SwitchField, TextareaField, TextField } from '../../components/Field';
import { apiPost } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { FormModal } from './FormModal';
import type { Automation, DialogProps, SwarmNode } from './types';

interface AutomationModalProps extends DialogProps {
  automation: Automation | null;
  upsList: Ups[];
  nodes: SwarmNode[];
  defaultUpsId: number | undefined;
  inDocker: boolean;
}

/** Creates or edits what Mira does during an outage. */
export function AutomationModal({ automation, upsList, nodes, defaultUpsId, inDocker, onClose, onSaved }: AutomationModalProps) {
  const [action, setAction] = useState<Automation['action']>(automation?.action ?? 'shutdown_sequence');
  const [upsId, setUpsId] = useState(automation?.ups_id ?? defaultUpsId ?? upsList[0]?.id);
  // One of another UPS could be turned back on in the middle of the outage
  const candidates = nodes.filter(node => node.ups_id === upsId);
  const save = async (values: Record<string, string>) => {
    await apiPost('/api/automations', {
      ...values, id: automation?.id, ups_id: Number(values.ups_id), trigger_value: Number(values.trigger_value),
      enabled: values.enabled ? 1 : 0, notify: values.notify ? 1 : 0,
      command: values.command ?? automation?.command ?? '', node_id: values.node_id ? Number(values.node_id) : null,
    });
    onSaved();
  };
  return (
    <FormModal title={automation ? 'Editar automatización' : 'Nueva automatización'} onSubmit={save} onClose={onClose}>
      <SelectField label="UPS" name="ups_id" required value={upsId} onChange={event => setUpsId(Number(event.target.value))} options={upsList.map(ups => ({ value: ups.id, label: ups.name }))} />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label="Durante un corte, cuando" name="trigger_type" defaultValue={automation?.trigger_type ?? 'battery_time_remaining'}
          options={[
            { value: 'battery_time_remaining', label: 'Queden estos minutos de batería' },
            { value: 'battery_percentage', label: 'La batería baje a este %' },
            { value: 'time_since_outage', label: 'Pasen estos minutos sin luz' },
          ]}
        />
        <TextField label="Valor" name="trigger_value" type="number" min={0} max={10_000} step="any" required defaultValue={automation?.trigger_value ?? 10} />
      </div>
      <SelectField
        label="Acción" name="action" value={action} onChange={event => setAction(event.target.value as Automation['action'])}
        options={[{ value: 'shutdown_sequence', label: 'Apagar todos los nodos por fases' }, { value: 'command', label: 'Ejecutar un comando' }]}
      />
      {action === 'command' && (
        <>
          <SelectField
            key={upsId} label="Nodo donde ejecutar" name="node_id" required={inDocker} defaultValue={candidates.some(node => node.id === automation?.node_id) ? automation!.node_id! : ''}
            help={!candidates.length && 'Este UPS todavía no tiene nodos.'}
            options={[{ value: '', label: inDocker ? 'Elige un nodo' : 'El equipo donde corre Mira' }, ...candidates.map(node => ({ value: node.id, label: `${node.name} (${node.host})${node.enabled ? '' : ', deshabilitado'}` }))]}
          />
          <TextareaField label="Comando" name="command" rows={2} required defaultValue={automation?.command} />
        </>
      )}
      <div className="flex flex-wrap gap-x-10 gap-y-2">
        <SwitchField label="Enviar alertas" name="notify" defaultChecked={automation?.notify !== 0} />
        <SwitchField label="Habilitada" name="enabled" defaultChecked={automation?.enabled !== 0} />
      </div>
    </FormModal>
  );
}
