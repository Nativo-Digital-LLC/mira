import { Form, Input, InputNumber, Radio, Select, Switch } from 'antd';
import { apiPost } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { FormModal } from './FormModal';
import type { Automation, DialogProps, SwarmNode } from './types';

type AutomationForm = Omit<Automation, 'id' | 'enabled' | 'notify'> & { enabled: boolean; notify: boolean };

interface AutomationModalProps extends DialogProps {
  automation: Automation | null;
  upsList: Ups[];
  nodes: SwarmNode[];
  defaultUpsId: number | undefined;
  inDocker: boolean;
}

/** Creates or edits what Mira does during an outage. */
export function AutomationModal({ automation, upsList, nodes, defaultUpsId, inDocker, onClose, onSaved }: AutomationModalProps) {
  const [form] = Form.useForm<AutomationForm>();
  const action = Form.useWatch('action', form) ?? automation?.action ?? 'shutdown_sequence';
  const save = async (values: AutomationForm) => {
    await apiPost('/api/automations', {
      ...values, id: automation?.id, enabled: values.enabled ? 1 : 0, notify: values.notify ? 1 : 0,
      command: values.command ?? '', node_id: values.action === 'command' ? values.node_id ?? null : null,
    });
    onSaved();
  };
  const nodeOptions = nodes.map(node => ({ value: node.id, label: `${node.name} (${node.host})` }));
  return (
    <FormModal
      title={automation ? 'Editar automatización' : 'Nueva automatización'} form={form} onSubmit={save} onClose={onClose}
      initialValues={automation
        ? { ...automation, enabled: automation.enabled === 1, notify: automation.notify === 1 }
        : { ups_id: defaultUpsId, action: 'shutdown_sequence', trigger_type: 'battery_time_remaining', trigger_value: 10, enabled: true, notify: true }}
    >
      <Form.Item name="ups_id" label="UPS" rules={[{ required: true }]}><Select options={upsList.map(ups => ({ value: ups.id, label: ups.name }))} /></Form.Item>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Form.Item name="trigger_type" label="Durante un corte, cuando" rules={[{ required: true }]}>
          <Select options={[
            { value: 'battery_time_remaining', label: 'Queden estos minutos de batería' },
            { value: 'battery_percentage', label: 'La batería baje a este %' },
            { value: 'time_since_outage', label: 'Pasen estos minutos sin luz' },
          ]} />
        </Form.Item>
        <Form.Item name="trigger_value" label="Valor" rules={[{ required: true }]}><InputNumber min={0} max={10_000} className="!w-full" /></Form.Item>
      </div>
      <Form.Item name="action" label="Acción">
        <Radio.Group options={[{ value: 'shutdown_sequence', label: 'Apagar todos los nodos por fases' }, { value: 'command', label: 'Ejecutar un comando' }]} />
      </Form.Item>
      {action === 'command' && (
        <>
          <Form.Item name="node_id" label="Nodo donde ejecutar" rules={[{ required: inDocker, message: 'Elige un nodo' }]}>
            <Select allowClear={!inDocker} placeholder={inDocker ? 'Elige un nodo' : 'El equipo donde corre Mira'} options={nodeOptions} />
          </Form.Item>
          <Form.Item name="command" label="Comando" rules={[{ required: true }]}><Input.TextArea rows={2} /></Form.Item>
        </>
      )}
      <div className="grid grid-cols-2 gap-x-4">
        <Form.Item name="notify" label="Enviar alertas" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="enabled" label="Habilitada" valuePropName="checked"><Switch /></Form.Item>
      </div>
    </FormModal>
  );
}
