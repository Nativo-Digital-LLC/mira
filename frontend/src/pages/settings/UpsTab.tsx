import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog, type Confirmation } from '../../components/ConfirmDialog';
import { SecretField, SelectField, SwitchField, TextField } from '../../components/Field';
import { Button } from '../../components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { LoadError, Loading } from '../../components/Notice';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiDelete, apiPost, getErrorMessage } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { FormModal } from './FormModal';
import type { DialogProps } from './types';

const DEFAULT_PORTS = { apcupsd: 3551, nut: 3493 };

function UpsModal({ ups, onClose, onSaved }: DialogProps & { ups: Ups | null }) {
  const [kind, setKind] = useState<Ups['kind']>(ups?.kind ?? 'apcupsd');
  const [port, setPort] = useState(String(ups?.port ?? DEFAULT_PORTS.apcupsd));
  const isFixed = ups?.from_env === 1;
  const save = async (values: Record<string, string>) => {
    // The address is not in the form when it is fixed, because its fields are disabled
    await apiPost('/api/ups', { host: ups?.host, ...values, id: ups?.id, kind, port: Number(port), enabled: values.enabled ? 1 : 0 });
    onSaved();
  };
  return (
    <FormModal title={ups ? `Editar ${ups.name}` : 'Nuevo UPS'} onSubmit={save} onClose={onClose}>
      <TextField label="Nombre" name="name" required defaultValue={ups?.name} />
      <SelectField
        label="Programa que lo controla" disabled={isFixed} value={kind} help={isFixed && 'La dirección viene de UPS_IP y UPS_PORT.'}
        options={[{ value: 'apcupsd', label: 'apcupsd' }, { value: 'nut', label: 'NUT (Network UPS Tools)' }]}
        onChange={event => { const next = event.target.value as Ups['kind']; setKind(next); setPort(String(DEFAULT_PORTS[next])); }}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Host o IP" name="host" required disabled={isFixed} defaultValue={ups?.host} />
        <TextField label="Puerto" type="number" min={1} max={65535} required disabled={isFixed} value={port} onChange={event => setPort(event.target.value)} />
      </div>
      {kind === 'nut' && (
        <>
          <TextField label="Nombre del UPS en NUT" name="ups_name" placeholder="ups" required defaultValue={ups?.ups_name ?? ''} />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField label="Usuario (opcional)" name="username" autoComplete="off" defaultValue={ups?.username ?? ''} />
            <SecretField label="Contraseña (opcional)" name="password" isStored={!!ups?.password} />
          </div>
        </>
      )}
      <SwitchField label="Vigilar este UPS" name="enabled" defaultChecked={ups?.enabled !== 0} />
    </FormModal>
  );
}

/** List of monitored UPS units. */
export function UpsTab({ live }: { live: LiveUps }) {
  const [editing, setEditing] = useState<Ups | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const { upsList, upsListError } = live;
  const confirmDelete = (ups: Ups) => setConfirmation({
    title: `¿Eliminar ${ups.name}?`, description: 'También se borrarán su historial y sus eventos. No se puede deshacer.', action: 'Eliminar', isDestructive: true,
    run: () => void apiDelete(`/api/ups/${ups.id}`).then(live.reload, reason => { toast.error(getErrorMessage(reason)); }),
  });
  if (!upsList) return upsListError ? <LoadError title="No se pudo cargar la lista de UPS" error={upsListError} onRetry={live.reload} /> : <Loading />;
  return (
    <section aria-labelledby="ups-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="ups-title" className="text-xl font-semibold">Equipos vigilados</h2>
        <Button onClick={() => setEditing('new')}>Añadir UPS</Button>
      </div>
      {!upsList.length ? <p className="border-t py-6 text-muted-foreground">Aún no hay ningún UPS</p> : (
        <Table>
          <TableHeader>
            <TableRow>
              {['Nombre', 'Programa', 'Dirección', 'Estado'].map(title => <TableHead key={title} scope="col">{title}</TableHead>)}
              <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {upsList.map(ups => (
              <TableRow key={ups.id}>
                <TableCell className="font-medium">{ups.name}</TableCell>
                <TableCell>{ups.kind === 'nut' ? 'NUT' : 'apcupsd'}</TableCell>
                <TableCell className="figures text-muted-foreground">{ups.host}:{ups.port}</TableCell>
                <TableCell className={ups.enabled ? '' : 'text-muted-foreground'}>{ups.enabled ? 'Activo' : 'Deshabilitado'}</TableCell>
                <TableCell className="pr-0">
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setEditing(ups)}>Editar</Button>
                    {!ups.from_env && <Button variant="ghost" onClick={() => confirmDelete(ups)}>Eliminar</Button>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && <UpsModal ups={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void live.reload(); }} />}
      <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </section>
  );
}
