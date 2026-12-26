import { Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Loading, Notice } from '../../components/Notice';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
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

interface Result {
  phases?: SimulatedNode[][];
  warnings?: string[];
  error?: string;
}

/** Checks the staged shutdown of a UPS without shutting anything down. */
export function SimulationModal({ ups, onClose }: { ups: Ups; onClose: () => void }) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(1);
  useEffect(() => {
    apiPost<Result>(`/api/ups/${ups.id}/simulate`).then(setResult, reason => setResult({ error: getErrorMessage(reason) }));
  }, [ups.id, attempt]);
  const phases = result?.phases ?? [];
  const total = phases.flat().length;
  const failed = phases.flat().filter(node => !node.ok);
  return (
    <Dialog open onOpenChange={isOpen => { if (!isOpen) onClose(); }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Simulacro de {ups.name}</DialogTitle>
          <DialogDescription>Comprueba el acceso y los permisos de cada nodo. No apaga nada.</DialogDescription>
        </DialogHeader>
        {!result && <Loading />}
        {result?.error && <Notice type="error" title={result.error} />}
        {result?.phases && !total && <Notice type="warning" title="Este UPS no tiene nodos habilitados" />}
        {total > 0 && (failed.length
          ? <Notice type="error" title={`${failed.length} de ${total} nodos no se ${failed.length === 1 ? 'podría' : 'podrían'} apagar`}>Corrige {failed.map(node => node.name).join(', ')} y repite el simulacro.</Notice>
          : <Notice type="success" title="Todos los nodos responden" />)}
        {result?.warnings?.map(warning => <Notice key={warning} type="warning" title={warning} />)}
        <ol className="space-y-6">
          {phases.map((phase, index) => (
            <li key={phase[0].id}>
              <h3 className="border-b pb-2 text-lg font-semibold">Fase {index + 1}{index > 0 && `, cuando la fase ${index} termine`}</h3>
              <ul className="divide-y">
                {phase.map(node => (
                  <li key={node.id} className="flex gap-3 py-3">
                    {node.ok ? <Check className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <X className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{node.name} <span className="figures font-normal text-muted-foreground">({node.host})</span></p>
                      <p className={node.ok ? 'text-muted-foreground' : ''}>{node.message}</p>
                      <code className="block text-sm break-all text-muted-foreground">{node.commands.join(' → ')}</code>
                    </div>
                    <span className={node.ok ? 'text-success' : 'text-destructive'}>{node.ok ? 'Listo' : 'Falla'}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        {result && <DialogFooter><Button variant="outline" onClick={() => { setResult(null); setAttempt(attempt + 1); }}>Repetir simulacro</Button></DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
