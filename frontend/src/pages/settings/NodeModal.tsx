import { Form, Input, InputNumber, Select, Switch } from 'antd';
import { apiPost } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { FormModal } from './FormModal';
import type { DialogProps, SwarmNode } from './types';

type NodeForm = Omit<SwarmNode, 'id' | 'enabled' | 'host_key'> & { enabled: boolean };

interface NodeModalProps extends DialogProps {
  node: SwarmNode | null;
  upsList: Ups[];
  defaultUpsId: number | undefined;
}

/** Creates or edits a machine that Mira can shut down. */
export function NodeModal({ node, upsList, defaultUpsId, onClose, onSaved }: NodeModalProps) {
  const [form] = Form.useForm<NodeForm>();
  const save = async (values: NodeForm) => {
    // Masked credentials are sent as they are: the server keeps the stored ones
    await apiPost('/api/nodes', { ...values, id: node?.id, enabled: values.enabled ? 1 : 0 });
    onSaved();
  };
  return (
    <FormModal
      title={node ? `Editar ${node.name}` : 'Nuevo nodo'} form={form} onSubmit={save} onClose={onClose}
      initialValues={node ? { ...node, enabled: node.enabled === 1 } : { ups_id: defaultUpsId, port: 22, node_order: 1, shutdown_cmd: 'sudo shutdown -h now', enabled: true }}
    >
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Form.Item name="name" label="Nombre" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="ups_id" label="UPS que lo alimenta" rules={[{ required: true }]}>
          <Select options={upsList.map(ups => ({ value: ups.id, label: ups.name }))} />
        </Form.Item>
        <Form.Item name="host" label="Host o IP" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="port" label="Puerto SSH" rules={[{ required: true }]}><InputNumber min={1} max={65535} className="!w-full" /></Form.Item>
        <Form.Item name="user" label="Usuario SSH" rules={[{ required: true }]}><Input autoComplete="off" /></Form.Item>
        <Form.Item name="password" label="Contraseña SSH"><Input.Password autoComplete="new-password" /></Form.Item>
      </div>
      <Form.Item name="private_key" label="Clave privada SSH" extra="Si existe, se usa en lugar de la contraseña. No puede tener contraseña propia.">
        <Input.TextArea rows={3} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
      </Form.Item>
      <Form.Item name="node_order" label="Orden de apagado" extra="Los números altos se apagan primero; los iguales, a la vez. Deja con 1 el equipo donde corre Mira." rules={[{ required: true }]}>
        <InputNumber min={1} max={99} />
      </Form.Item>
      <Form.Item name="shutdown_cmd" label="Comando de apagado" rules={[{ required: true }]}><Input /></Form.Item>
      <Form.Item name="ups_cmd" label="Comando para apagar el UPS (opcional)" extra="Corta la energía de todo lo conectado. Se ejecuta al final, justo antes de apagar este nodo, y solo si los demás ya se apagaron. El UPS debe tener un retardo de corte suficiente.">
        <Input />
      </Form.Item>
      <Form.Item name="mac" label="Dirección MAC (opcional)" extra="Permite encenderlo por red cuando vuelva la energía."><Input placeholder="aa:bb:cc:dd:ee:ff" /></Form.Item>
      <Form.Item name="enabled" label="Habilitado" valuePropName="checked"><Switch /></Form.Item>
    </FormModal>
  );
}
