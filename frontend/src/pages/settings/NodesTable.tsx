import { App, Button, Space, Table, Tag } from 'antd';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiDelete, apiPost, getErrorMessage } from '../../lib/api';
import { NodeModal } from './NodeModal';
import type { SwarmNode } from './types';

interface NodesTableProps {
  nodes: SwarmNode[];
  live: LiveUps;
  onChanged: () => void;
}

/** Machines that Mira can shut down and wake. */
export function NodesTable({ nodes, live, onChanged }: NodesTableProps) {
  const { message, modal } = App.useApp();
  const [editing, setEditing] = useState<SwarmNode | 'new' | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const upsList = live.upsList ?? [];

  const run = async (node: SwarmNode, action: () => Promise<string>) => {
    setBusyId(node.id);
    try {
      message.success(await action());
    } catch (error) {
      message.error(getErrorMessage(error));
    } finally {
      setBusyId(null);
      onChanged();
    }
  };
  const testSsh = (node: SwarmNode) => run(node, async () => {
    const result = await apiPost<{ ok: boolean; message: string }>(`/api/nodes/${node.id}/test-ssh`);
    if (!result.ok) throw new Error(result.message);
    return result.message;
  });
  const wake = (node: SwarmNode) => run(node, async () => {
    await apiPost(`/api/nodes/${node.id}/wake`);
    return `Señal de encendido enviada a ${node.name}`;
  });
  const confirmForget = (node: SwarmNode) => modal.confirm({
    title: `¿Olvidar la huella SSH de ${node.name}?`, content: 'Hazlo solo si reinstalaste el equipo. Mira confiará en la identidad que presente la próxima vez.',
    okText: 'Olvidar', cancelText: 'Cancelar', onOk: () => run(node, () => apiPost(`/api/nodes/${node.id}/forget-host-key`).then(() => 'Huella olvidada')),
  });
  const confirmDelete = (node: SwarmNode) => modal.confirm({
    title: `¿Eliminar ${node.name}?`, okText: 'Eliminar', okButtonProps: { danger: true }, cancelText: 'Cancelar',
    onOk: () => run(node, () => apiDelete(`/api/nodes/${node.id}`).then(() => 'Nodo eliminado')),
  });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Nodos</h2>
        <Button icon={<Plus size={16} aria-hidden />} disabled={!upsList.length} onClick={() => setEditing('new')}>Añadir nodo</Button>
      </div>
      <Table<SwarmNode>
        rowKey="id" size="small" pagination={false} scroll={{ x: 'max-content' }} dataSource={nodes} locale={{ emptyText: 'Aún no hay nodos' }}
        columns={[
          { title: 'Orden', dataIndex: 'node_order' },
          { title: 'Nombre', dataIndex: 'name' },
          { title: 'Host', render: (_, node) => `${node.user}@${node.host}` },
          { title: 'UPS', render: (_, node) => upsList.find(ups => ups.id === node.ups_id)?.name ?? '—' },
          { title: 'Estado', render: (_, node) => (node.enabled ? <Tag color="success">Activo</Tag> : <Tag>Deshabilitado</Tag>) },
          {
            title: 'Acciones', width: 270, render: (_, node) => (
              <Space wrap className="w-64">
                <Button size="small" onClick={() => setEditing(node)}>Editar</Button>
                <Button size="small" loading={busyId === node.id} onClick={() => void testSsh(node)}>Probar SSH</Button>
                {node.host_key && <Button size="small" onClick={() => confirmForget(node)}>Olvidar huella</Button>}
                {node.mac && <Button size="small" onClick={() => void wake(node)}>Encender</Button>}
                <Button size="small" danger onClick={() => confirmDelete(node)}>Eliminar</Button>
              </Space>
            ),
          },
        ]}
      />
      {editing && (
        <NodeModal
          node={editing === 'new' ? null : editing} upsList={upsList} defaultUpsId={live.selected?.id}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
    </section>
  );
}
