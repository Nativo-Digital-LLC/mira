import { Ellipsis } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog, type Confirmation } from '../../components/ConfirmDialog';
import { PendingButton } from '../../components/PendingButton';
import { Button } from '../../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiDelete, apiPost, getErrorMessage } from '../../lib/api';
import { planPhases } from '../../lib/outagePlan';
import { NodeModal } from './NodeModal';
import type { SwarmNode } from './types';

interface NodesTableProps {
  nodes: SwarmNode[];
  live: LiveUps;
  onChanged: () => void;
}

/** Machines that Mira can shut down and wake. */
export function NodesTable({ nodes, live, onChanged }: NodesTableProps) {
  const [editing, setEditing] = useState<SwarmNode | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const upsList = live.upsList ?? [];
  const sorted = [...nodes].sort((a, b) => a.ups_id - b.ups_id || b.node_order - a.node_order);
  const getPhase = (node: SwarmNode) => planPhases(nodes.filter(item => item.ups_id === node.ups_id)).findIndex(phase => phase.includes(node)) + 1;

  const run = async (node: SwarmNode, action: () => Promise<string>) => {
    setBusyId(node.id);
    try {
      toast.success(await action());
    } catch (error) {
      toast.error(getErrorMessage(error));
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
  const confirmForget = (node: SwarmNode) => setConfirmation({
    title: `¿Olvidar la huella SSH de ${node.name}?`, description: `La guardada es ${node.host_key}. Hazlo solo si reinstalaste el equipo: Mira confiará en la identidad que presente la próxima vez.`,
    action: 'Olvidar', run: () => void run(node, () => apiPost(`/api/nodes/${node.id}/forget-host-key`).then(() => 'Huella olvidada')),
  });
  const confirmDelete = (node: SwarmNode) => setConfirmation({
    title: `¿Eliminar ${node.name}?`, description: 'Mira dejará de apagarlo durante los cortes.', action: 'Eliminar', isDestructive: true,
    run: () => void run(node, () => apiDelete(`/api/nodes/${node.id}`).then(() => 'Nodo eliminado')),
  });

  return (
    <section aria-labelledby="nodes-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="nodes-title" className="text-xl font-semibold">Nodos</h2>
        <Button variant="outline" disabled={!upsList.length} onClick={() => setEditing('new')}>Añadir nodo</Button>
      </div>
      {!nodes.length ? <p className="border-t py-6 text-muted-foreground">Aún no hay nodos</p> : (
        <Table>
          <TableHeader>
            <TableRow>
              {['Fase', 'Nodo', 'Acceso', 'UPS', 'Estado'].map(title => <TableHead key={title} scope="col">{title}</TableHead>)}
              <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map(node => (
              <TableRow key={node.id}>
                <TableCell className="figures whitespace-nowrap">{getPhase(node) || '—'} <span className="text-muted-foreground">(orden {node.node_order})</span></TableCell>
                <TableCell className="font-medium">{node.name}{node.runs_mira === 1 && <span className="block text-sm font-normal text-muted-foreground">Aquí corre Mira</span>}</TableCell>
                <TableCell className="figures text-muted-foreground">{node.user}@{node.host}</TableCell>
                <TableCell>{upsList.find(ups => ups.id === node.ups_id)?.name ?? '—'}</TableCell>
                <TableCell className={node.enabled ? '' : 'text-muted-foreground'}>{node.enabled ? 'Activo' : 'Deshabilitado'}</TableCell>
                <TableCell className="pr-0">
                  <div className="flex justify-end gap-2">
                    <PendingButton variant="outline" isPending={busyId === node.id} onClick={() => void testSsh(node)}>Probar SSH</PendingButton>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={`Más acciones de ${node.name}`}><Ellipsis aria-hidden /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(node)}>Editar</DropdownMenuItem>
                        {node.mac && <DropdownMenuItem onSelect={() => void wake(node)}>Encender</DropdownMenuItem>}
                        {node.host_key && <DropdownMenuItem onSelect={() => confirmForget(node)}>Olvidar huella</DropdownMenuItem>}
                        <DropdownMenuItem variant="destructive" onSelect={() => confirmDelete(node)}>Eliminar</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && (
        <NodeModal
          node={editing === 'new' ? null : editing} upsList={upsList} defaultUpsId={live.selected?.id}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </section>
  );
}
