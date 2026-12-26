import { useState } from 'react';
import { SecretField, SelectField, TextField } from '../../components/Field';
import { Notice } from '../../components/Notice';
import { PendingButton } from '../../components/PendingButton';
import { Switch } from '../../components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { readForm } from '../../lib/form';
import { EVENT_LABELS } from '../../lib/ups';
import { PushSettings } from './PushSettings';
import type { Meta, Settings } from './types';

const CHANNELS = [['email', 'Correo'], ['push', 'Push'], ['webhook', 'Webhook']] as const;

interface AlertsTabProps {
  settings: Settings;
  meta: Meta;
  alertTypes: string[];
  saveSettings: (updates: Settings) => Promise<boolean>;
}

interface TestResult {
  channel: string;
  ok: boolean;
  message: string;
}

function ChannelsForm({ settings, meta, saveSettings }: Omit<AlertsTabProps, 'alertTypes'>) {
  const [saveCount, setSaveCount] = useState(0); // Empties the secrets already saved
  const { submit, isPending } = useSubmit(async (values: Settings) => { if (await saveSettings(values)) setSaveCount(count => count + 1); });
  return (
    <form className="space-y-10" onSubmit={event => void submit(readForm(event))}>
      <section className="space-y-5">
        <h2 className="text-xl font-semibold">Correo (Resend)</h2>
        <SecretField key={`key-${saveCount}`} label="API key" name="resend_api_key" isStored={!!settings.resend_api_key} />
        <TextField label="Remitente" name="resend_from" placeholder="Mira <alertas@tudominio.com>" defaultValue={settings.resend_from} />
        <TextField label="Destinatarios, separados por comas" name="resend_to" defaultValue={settings.resend_to} />
        <TextField
          label="Dirección pública de Mira" name="public_url" type="url" disabled={meta.publicUrlFromEnv} placeholder="https://mira.tudominio.com" defaultValue={settings.public_url}
          help={meta.publicUrlFromEnv ? 'La define la variable PUBLIC_URL.' : 'Necesaria para recuperar la contraseña por correo.'}
        />
      </section>
      <section className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold">Webhook o ntfy</h2>
          <p className="mt-1 text-muted-foreground">Un servidor en tu red local sigue avisando aunque el corte te deje sin Internet.</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <SelectField label="Formato" name="webhook_format" defaultValue={settings.webhook_format} options={[{ value: 'json', label: 'JSON' }, { value: 'ntfy', label: 'ntfy' }]} />
          <TextField label="URL" name="webhook_url" type="url" className="sm:col-span-2" placeholder="http://192.168.1.5/mira" defaultValue={settings.webhook_url} />
        </div>
        <SecretField key={`token-${saveCount}`} label="Token (opcional)" name="webhook_token" isStored={!!settings.webhook_token} />
      </section>
      <PendingButton type="submit" isPending={isPending}>Guardar</PendingButton>
    </form>
  );
}

function TestAlerts() {
  const [results, setResults] = useState<TestResult[]>([]);
  const { submit, isPending, error } = useSubmit(async () => {
    setResults((await apiPost<{ results: TestResult[] }>('/api/alerts/test')).results);
  });
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Probar los canales</h2>
      <PendingButton variant="outline" isPending={isPending} onClick={() => void submit(undefined)}>Enviar alerta de prueba</PendingButton>
      {error && <Notice type="error" title={error} />}
      {results.map(result => (
        <Notice key={result.channel} type={result.ok ? 'success' : result.message === 'sin configurar' ? 'info' : 'error'} title={`${result.channel}: ${result.message}`} />
      ))}
    </section>
  );
}

/** Alert channels and which events use each one. */
export function AlertsTab({ settings, meta, alertTypes, saveSettings }: AlertsTabProps) {
  return (
    <div className="grid items-start gap-x-16 gap-y-10 lg:grid-cols-2">
      <div className="min-w-0 space-y-10">
        <ChannelsForm settings={settings} meta={meta} saveSettings={saveSettings} />
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Notificaciones push</h2>
          <PushSettings />
        </section>
        <TestAlerts />
      </div>
      <section className="min-w-0">
        <h2 className="mb-3 text-xl font-semibold">Qué eventos avisan</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Evento</TableHead>
              {CHANNELS.map(([channel, label]) => <TableHead key={channel} scope="col" className="px-2 text-center">{label}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {alertTypes.map(type => (
              <TableRow key={type}>
                <TableHead scope="row" className="py-2 font-normal whitespace-normal text-foreground">{EVENT_LABELS[type] ?? type}</TableHead>
                {CHANNELS.map(([channel, label]) => {
                  const key = `alert_${channel}_${type}`;
                  return (
                    <TableCell key={channel} className="px-2 text-center">
                      <Switch aria-label={`${EVENT_LABELS[type] ?? type}: ${label}`} checked={settings[key] === '1'} onCheckedChange={checked => void saveSettings({ [key]: checked ? '1' : '0' })} />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
