import { Alert, App, Button, Form, Input, Select, Switch } from 'antd';
import { useState } from 'react';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { EVENT_LABELS } from '../../lib/ups';
import { PushSettings } from './PushSettings';
import type { Meta, Settings } from './types';

const CHANNELS = [['email', 'Correo'], ['push', 'Push'], ['webhook', 'Webhook']] as const;

interface AlertsTabProps {
  settings: Settings;
  meta: Meta;
  alertTypes: string[];
  saveSettings: (updates: Settings) => Promise<void>;
}

interface TestResult {
  channel: string;
  ok: boolean;
  message: string;
}

function ChannelsForm({ settings, meta, saveSettings }: Omit<AlertsTabProps, 'alertTypes'>) {
  return (
    <Form<Settings> layout="vertical" initialValues={settings} onFinish={values => void saveSettings(values)} className="max-w-2xl">
      <h2 className="mb-4 font-medium">Correo (Resend)</h2>
      <Form.Item name="resend_api_key" label="API key"><Input.Password autoComplete="new-password" /></Form.Item>
      <Form.Item name="resend_from" label="Remitente"><Input placeholder="Mira <alertas@tudominio.com>" /></Form.Item>
      <Form.Item name="resend_to" label="Destinatarios, separados por comas"><Input /></Form.Item>
      <Form.Item
        name="public_url" label="Dirección pública de Mira"
        extra={meta.publicUrlFromEnv ? 'La define la variable PUBLIC_URL.' : 'Necesaria para recuperar la contraseña por correo.'}
        rules={[{ type: 'url', message: 'Escribe una dirección completa, con http:// o https://' }]}
      >
        <Input disabled={meta.publicUrlFromEnv} placeholder="https://mira.tudominio.com" />
      </Form.Item>
      <h2 className="mb-4 mt-8 font-medium">Webhook o ntfy</h2>
      <p className="mb-4 text-sm text-muted">Un servidor en tu red local sigue avisando aunque el corte te deje sin Internet.</p>
      <div className="grid gap-x-4 sm:grid-cols-3">
        <Form.Item name="webhook_format" label="Formato"><Select options={[{ value: 'json', label: 'JSON' }, { value: 'ntfy', label: 'ntfy' }]} /></Form.Item>
        <Form.Item name="webhook_url" label="URL" className="sm:col-span-2" rules={[{ type: 'url', message: 'La URL no es válida' }]}><Input placeholder="http://192.168.1.5/mira" /></Form.Item>
      </div>
      <Form.Item name="webhook_token" label="Token (opcional)"><Input.Password autoComplete="new-password" /></Form.Item>
      <Button type="primary" htmlType="submit">Guardar</Button>
    </Form>
  );
}

function TestButton() {
  const [results, setResults] = useState<TestResult[]>([]);
  const { submit, isPending, error } = useSubmit(async () => {
    setResults((await apiPost<{ results: TestResult[] }>('/api/alerts/test')).results);
  });
  return (
    <div className="max-w-2xl space-y-3">
      <Button loading={isPending} onClick={() => void submit(undefined)}>Enviar alerta de prueba</Button>
      {error && <Alert type="error" showIcon title={error} />}
      {results.map(result => (
        <Alert key={result.channel} showIcon type={result.ok ? 'success' : result.message === 'sin configurar' ? 'info' : 'error'} title={`${result.channel}: ${result.message}`} />
      ))}
    </div>
  );
}

/** Alert channels and which events use each one. */
export function AlertsTab({ settings, meta, alertTypes, saveSettings }: AlertsTabProps) {
  const { message } = App.useApp();
  return (
    <div className="space-y-8">
      <ChannelsForm settings={settings} meta={meta} saveSettings={saveSettings} />
      <section className="space-y-4">
        <h2 className="font-medium">Notificaciones push</h2>
        <PushSettings />
      </section>
      <TestButton />
      <section>
        <h2 className="mb-2 font-medium">Qué eventos avisan</h2>
        <div className="overflow-x-auto">
          <table className="w-full max-w-2xl text-sm">
            <thead>
              <tr className="border-b border-surface-container-highest text-muted">
                <th scope="col" className="py-2 pr-4 text-left font-medium">Evento</th>
                {CHANNELS.map(([channel, label]) => <th key={channel} scope="col" className="px-3 font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {alertTypes.map(type => (
                <tr key={type} className="border-b border-surface-container-highest">
                  <th scope="row" className="py-2.5 pr-4 text-left font-normal">{EVENT_LABELS[type] ?? type}</th>
                  {CHANNELS.map(([channel, label]) => {
                    const key = `alert_${channel}_${type}`;
                    return (
                      <td key={channel} className="px-3 text-center">
                        <Switch
                          size="small" aria-label={`${EVENT_LABELS[type] ?? type}: ${label}`} checked={settings[key] === '1'}
                          onChange={checked => { message.destroy(); void saveSettings({ [key]: checked ? '1' : '0' }); }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
