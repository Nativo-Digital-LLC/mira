import { App, Button, Form, Input, InputNumber, Select, Space, Switch, Table, Tag } from 'antd';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiDelete, apiPost } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { FormModal } from './FormModal';
import type { DialogProps } from './types';

const DEFAULT_PORTS = { apcupsd: 3551, nut: 3493 };
type UpsForm = Omit<Ups, 'id' | 'enabled' | 'from_env'> & { enabled: boolean };

function UpsModal({ ups, onClose, onSaved }: DialogProps & { ups: Ups | null }) {
  const [form] = Form.useForm<UpsForm>();
  const kind = Form.useWatch('kind', form) ?? ups?.kind ?? 'apcupsd';
  const isFixed = ups?.from_env === 1;
  const save = async (values: UpsForm) => {
    await apiPost('/api/ups', { ...values, id: ups?.id, enabled: values.enabled ? 1 : 0 });
    onSaved();
  };
  return (
    <FormModal
      title={ups ? `Editar ${ups.name}` : 'Nuevo UPS'} form={form} onSubmit={save} onClose={onClose}
      initialValues={ups ? { ...ups, enabled: ups.enabled === 1 } : { kind: 'apcupsd', port: DEFAULT_PORTS.apcupsd, enabled: true }}
    >
      <Form.Item name="name" label="Nombre" rules={[{ required: true }]}><Input /></Form.Item>
      <Form.Item name="kind" label="Programa que lo controla" extra={isFixed && 'La dirección viene de UPS_IP y UPS_PORT.'}>
        <Select
          disabled={isFixed} options={[{ value: 'apcupsd', label: 'apcupsd' }, { value: 'nut', label: 'NUT (Network UPS Tools)' }]}
          onChange={(value: Ups['kind']) => form.setFieldValue('port', DEFAULT_PORTS[value])}
        />
      </Form.Item>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Form.Item name="host" label="Host o IP" rules={[{ required: true }]}><Input disabled={isFixed} /></Form.Item>
        <Form.Item name="port" label="Puerto" rules={[{ required: true }]}><InputNumber disabled={isFixed} min={1} max={65535} className="!w-full" /></Form.Item>
      </div>
      {kind === 'nut' && (
        <>
          <Form.Item name="ups_name" label="Nombre del UPS en NUT" rules={[{ required: true }]}><Input placeholder="ups" /></Form.Item>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Form.Item name="username" label="Usuario (opcional)"><Input autoComplete="off" /></Form.Item>
            <Form.Item name="password" label="Contraseña (opcional)"><Input.Password autoComplete="new-password" /></Form.Item>
          </div>
        </>
      )}
      <Form.Item name="enabled" label="Vigilar este UPS" valuePropName="checked"><Switch /></Form.Item>
    </FormModal>
  );
}

/** List of monitored UPS units. */
export function UpsTab({ live }: { live: LiveUps }) {
  const { modal } = App.useApp();
  const [editing, setEditing] = useState<Ups | 'new' | null>(null);
  const confirmDelete = (ups: Ups) => modal.confirm({
    title: `¿Eliminar ${ups.name}?`, content: 'También se borrarán su historial y sus eventos. No se puede deshacer.',
    okText: 'Eliminar', okButtonProps: { danger: true }, cancelText: 'Cancelar',
    onOk: () => apiDelete(`/api/ups/${ups.id}`).then(live.reload, error => { modal.error({ title: 'No se eliminó', content: error.message }); }),
  });
  return (
    <div className="space-y-4">
      <Button type="primary" icon={<Plus size={16} aria-hidden />} onClick={() => setEditing('new')}>Añadir UPS</Button>
      <Table<Ups>
        rowKey="id" size="small" pagination={false} scroll={{ x: 'max-content' }} dataSource={live.upsList ?? []}
        locale={{ emptyText: 'Aún no hay ningún UPS' }}
        columns={[
          { title: 'Nombre', dataIndex: 'name' },
          { title: 'Programa', dataIndex: 'kind', render: (kind: Ups['kind']) => (kind === 'nut' ? 'NUT' : 'apcupsd') },
          { title: 'Dirección', render: (_, ups) => `${ups.host}:${ups.port}` },
          { title: 'Estado', render: (_, ups) => (ups.enabled ? <Tag color="success">Activo</Tag> : <Tag>Deshabilitado</Tag>) },
          {
            title: 'Acciones', render: (_, ups) => (
              <Space>
                <Button size="small" onClick={() => setEditing(ups)}>Editar</Button>
                {!ups.from_env && <Button size="small" danger onClick={() => confirmDelete(ups)}>Eliminar</Button>}
              </Space>
            ),
          },
        ]}
      />
      {editing && <UpsModal ups={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void live.reload(); }} />}
    </div>
  );
}
