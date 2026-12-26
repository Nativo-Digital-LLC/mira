import { Alert, App, Button, Form, Input, InputNumber, Space, Switch, Table, Tag } from 'antd';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiDelete, apiGet, getErrorMessage } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { AutomationModal } from './AutomationModal';
import { NodesTable } from './NodesTable';
import { SimulationModal } from './SimulationModal';
import type { Automation, Settings, SwarmNode } from './types';

const TRIGGERS: Record<Automation['trigger_type'], (value: number) => string> = {
  time_since_outage: value => `Tras ${value} min sin luz`,
  battery_percentage: value => `Batería al ${value} %`,
  battery_time_remaining: value => `Quedan ${value} min`,
};

interface AutomationTabProps {
  live: LiveUps;
  settings: Settings;
  inDocker: boolean;
  saveSettings: (updates: Settings) => Promise<void>;
}

/** Everything that happens on its own during and after an outage. */
export function AutomationTab({ live, settings, inDocker, saveSettings }: AutomationTabProps) {
  const { message, modal } = App.useApp();
  const [nodes, setNodes] = useState<SwarmNode[]>([]);
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [editing, setEditing] = useState<Automation | 'new' | null>(null);
  const [simulating, setSimulating] = useState<Ups | null>(null);
  const upsList = live.upsList ?? [];
  const isEnabled = settings.automation_enabled === '1';

  const load = useCallback(() => Promise.all([apiGet<SwarmNode[]>('/api/nodes'), apiGet<Automation[]>('/api/automations')]).then(
    ([loadedNodes, loadedAutomations]) => { setNodes(loadedNodes); setAutomations(loadedAutomations); },
    error => { message.error(getErrorMessage(error)); },
  ), [message]);
  useEffect(() => { void load(); }, [load]);

  const confirmDelete = (automation: Automation) => modal.confirm({
    title: '¿Eliminar la automatización?', okText: 'Eliminar', okButtonProps: { danger: true }, cancelText: 'Cancelar',
    onOk: () => apiDelete(`/api/automations/${automation.id}`).then(load, error => { message.error(getErrorMessage(error)); }),
  });

  return (
    <div className="space-y-8">
      <label className="flex items-center gap-3 font-medium">
        <Switch checked={isEnabled} onChange={checked => void saveSettings({ automation_enabled: checked ? '1' : '0' })} />
        Ejecutar automatizaciones durante los cortes
      </label>
      {isEnabled && !automations.some(automation => automation.enabled) && (
        <Alert type="warning" showIcon title="Ningún equipo se apagará" description="Añade una automatización. Tener nodos no basta." />
      )}
      {!isEnabled && automations.length > 0 && <Alert type="warning" showIcon title="Las automatizaciones están desactivadas" />}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Automatizaciones</h2>
          <Space wrap>
            {live.selected && <Button onClick={() => setSimulating(live.selected)}>Simular apagado de {live.selected.name}</Button>}
            <Button icon={<Plus size={16} aria-hidden />} disabled={!upsList.length} onClick={() => setEditing('new')}>Añadir automatización</Button>
          </Space>
        </div>
        <Table<Automation>
          rowKey="id" size="small" pagination={false} scroll={{ x: 'max-content' }} dataSource={automations} locale={{ emptyText: 'Aún no hay automatizaciones' }}
          columns={[
            { title: 'UPS', render: (_, item) => upsList.find(ups => ups.id === item.ups_id)?.name ?? '—' },
            { title: 'Cuándo', render: (_, item) => TRIGGERS[item.trigger_type](item.trigger_value) },
            {
              title: 'Acción', render: (_, item) => (item.action === 'shutdown_sequence' ? 'Apagar todos los nodos por fases'
                : <span><code>{item.command}</code> en {nodes.find(node => node.id === item.node_id)?.name ?? 'el equipo de Mira'}</span>),
            },
            { title: 'Estado', render: (_, item) => (item.enabled ? <Tag color="success">Activa</Tag> : <Tag>Deshabilitada</Tag>) },
            {
              title: 'Acciones', render: (_, item) => (
                <Space>
                  <Button size="small" onClick={() => setEditing(item)}>Editar</Button>
                  <Button size="small" danger onClick={() => confirmDelete(item)}>Eliminar</Button>
                </Space>
              ),
            },
          ]}
        />
      </section>

      <NodesTable nodes={nodes} live={live} onChanged={() => void load()} />

      <section>
        <h2 className="mb-4 font-medium">Tiempos y encendido remoto</h2>
        <Form
          layout="vertical" className="max-w-xl"
          initialValues={{ wait: Number(settings.shutdown_wait_seconds), charge: Number(settings.wol_min_charge), broadcast: settings.wol_broadcast }}
          onFinish={values => void saveSettings({ shutdown_wait_seconds: String(values.wait), wol_min_charge: String(values.charge), wol_broadcast: values.broadcast ?? '' })}
        >
          <Form.Item name="wait" label="Espera máxima a que se apague cada nodo (segundos)" rules={[{ required: true }]}><InputNumber min={5} max={1800} precision={0} /></Form.Item>
          <Form.Item name="charge" label="Encender los nodos cuando la batería llegue a (%)" extra="Solo los que Mira apagó y tienen dirección MAC." rules={[{ required: true }]}><InputNumber min={0} max={100} precision={0} /></Form.Item>
          <Form.Item name="broadcast" label="Dirección de difusión" extra="En Docker usa la de tu red, por ejemplo 192.168.1.255, o la red del anfitrión. Vacía usa 255.255.255.255."><Input /></Form.Item>
          <Button htmlType="submit">Guardar</Button>
        </Form>
      </section>

      {editing && (
        <AutomationModal
          automation={editing === 'new' ? null : editing} upsList={upsList} nodes={nodes} defaultUpsId={live.selected?.id} inDocker={inDocker}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }}
        />
      )}
      {simulating && <SimulationModal ups={simulating} onClose={() => setSimulating(null)} />}
    </div>
  );
}
