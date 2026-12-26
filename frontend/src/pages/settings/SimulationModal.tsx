import { Alert, Modal, Spin, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { apiPost, getErrorMessage } from '../../lib/api';
import type { Ups } from '../../lib/ups';

interface SimulatedNode {
  id: number;
  name: string;
  host: string;
  commands: string[];
  ok: boolean;
  message: string;
}

/** Checks the staged shutdown of a UPS without shutting anything down. */
export function SimulationModal({ ups, onClose }: { ups: Ups; onClose: () => void }) {
  const [phases, setPhases] = useState<SimulatedNode[][] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiPost<{ phases: SimulatedNode[][] }>(`/api/ups/${ups.id}/simulate`).then(
      result => setPhases(result.phases), reason => setError(getErrorMessage(reason)),
    );
  }, [ups.id]);
  const failures = phases?.flat().filter(node => !node.ok).length ?? 0;
  return (
    <Modal open title={`Simulacro de ${ups.name}`} footer={null} onCancel={onClose} width={600}>
      <p className="mb-4 text-sm text-muted">Comprueba el acceso y los permisos de cada nodo. No apaga nada.</p>
      {error && <Alert type="error" showIcon title={error} />}
      {!phases && !error && <Spin className="block py-8" />}
      {phases?.length === 0 && <Alert type="warning" showIcon title="Este UPS no tiene nodos habilitados" />}
      {!!phases?.length && (
        <div className="space-y-4">
          <Alert type={failures ? 'error' : 'success'} showIcon title={failures ? `${failures} nodo(s) no se podrían apagar` : 'Todos los nodos responden'} />
          <ol className="space-y-4">
            {phases.map((phase, index) => (
              <li key={phase[0].id}>
                <h3 className="mb-1 text-sm font-medium">Fase {index + 1}</h3>
                <ul className="divide-y divide-surface-container-highest">
                  {phase.map(node => (
                    <li key={node.id} className="py-2 text-sm">
                      <Tag color={node.ok ? 'success' : 'error'}>{node.ok ? 'Listo' : 'Falla'}</Tag> {node.name} ({node.host})
                      <span className="mt-1 block text-muted">{node.message}</span>
                      <code className="block break-all text-xs text-muted">{node.commands.join(' → ')}</code>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}
