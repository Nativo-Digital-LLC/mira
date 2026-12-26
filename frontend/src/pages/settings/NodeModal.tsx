import { SecretField, SelectField, SwitchField, TextField } from '../../components/Field';
import { apiPost } from '../../lib/api';
import type { Ups } from '../../lib/ups';
import { FormModal } from './FormModal';
import type { DialogProps, SwarmNode } from './types';

interface NodeModalProps extends DialogProps {
  node: SwarmNode | null;
  upsList: Ups[];
  defaultUpsId: number | undefined;
}

/** Creates or edits a machine that Mira can shut down. */
export function NodeModal({ node, upsList, defaultUpsId, onClose, onSaved }: NodeModalProps) {
  const save = async (values: Record<string, string>) => {
    await apiPost('/api/nodes', {
      ...values, id: node?.id, ups_id: Number(values.ups_id), port: Number(values.port), node_order: Number(values.node_order), enabled: values.enabled ? 1 : 0, runs_mira: values.runs_mira ? 1 : 0,
    });
    onSaved();
  };
  return (
    <FormModal title={node ? `Editar ${node.name}` : 'Nuevo nodo'} onSubmit={save} onClose={onClose}>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Nombre" name="name" required defaultValue={node?.name} />
        <SelectField label="UPS que lo alimenta" name="ups_id" required defaultValue={node?.ups_id ?? defaultUpsId} options={upsList.map(ups => ({ value: ups.id, label: ups.name }))} />
        <TextField label="Host o IP" name="host" required defaultValue={node?.host} help={node?.host_key && <>Huella SSH: <span className="break-all">{node.host_key}</span></>} />
        <TextField label="Puerto SSH" name="port" type="number" min={1} max={65535} required defaultValue={node?.port ?? 22} />
        <TextField label="Usuario SSH" name="user" autoComplete="off" required defaultValue={node?.user} />
        <SecretField label="Contraseña SSH" name="password" isStored={!!node?.password} />
      </div>
      <SecretField
        label="Clave privada SSH" name="private_key" isMultiline isStored={!!node?.private_key} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
        help="Si existe, se usa en lugar de la contraseña. No puede tener contraseña propia."
      />
      <TextField
        label="Orden de apagado" name="node_order" type="number" min={1} max={99} required defaultValue={node?.node_order ?? 1}
        help="Los números altos se apagan primero; los iguales, a la vez."
      />
      <TextField label="Comando de apagado" name="shutdown_cmd" required defaultValue={node?.shutdown_cmd ?? 'sudo shutdown -h now'} />
      <TextField
        label="Comando para apagar el UPS (opcional)" name="ups_cmd" defaultValue={node?.ups_cmd ?? ''}
        help="Corta la energía de todo lo conectado. Se ejecuta al final, justo antes de apagar este nodo, y solo si los demás ya se apagaron. El UPS debe tener un retardo de corte suficiente."
      />
      <TextField label="Dirección MAC (opcional)" name="mac" placeholder="aa:bb:cc:dd:ee:ff" defaultValue={node?.mac ?? ''} help="Permite encenderlo por red cuando vuelva la energía." />
      <SwitchField label="Aquí corre Mira" name="runs_mira" defaultChecked={node?.runs_mira === 1} help="Este nodo se apagará el último, sin importar su orden: al apagarse Mira, nadie más recibe órdenes." />
      <SwitchField label="Habilitado" name="enabled" defaultChecked={node?.enabled !== 0} />
    </FormModal>
  );
}
