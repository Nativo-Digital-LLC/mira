import { Alert, App, Button, Spin, Tabs } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/Card';
import { useAuth } from '../../contexts/auth';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiGet, apiPost, getErrorMessage } from '../../lib/api';
import { AlertsTab } from './AlertsTab';
import { AutomationTab } from './AutomationTab';
import type { Meta, Settings } from './types';
import { UpsTab } from './UpsTab';

interface LoadedSettings {
  settings: Settings;
  meta: Meta;
  alertTypes: string[];
}

/** Settings screen, with one tab per area. */
export default function SettingsPage({ live }: { live: LiveUps }) {
  const { tab = 'automation' } = useParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { message } = App.useApp();
  const [loaded, setLoaded] = useState<LoadedSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => Promise.all([
    apiGet<Settings>('/api/settings'), apiGet<Meta>('/api/meta'), apiGet<string[]>('/api/alerts/types'),
  ]).then(
    ([settings, meta, alertTypes]) => { setError(null); setLoaded({ settings, meta, alertTypes }); },
    reason => setError(getErrorMessage(reason)),
  ), []);
  useEffect(() => { void load(); }, [load]);

  const saveSettings = async (updates: Settings) => {
    try {
      await apiPost('/api/settings', updates);
      setLoaded(previous => previous && { ...previous, settings: { ...previous.settings, ...updates } });
      message.success('Guardado');
    } catch (reason) {
      message.error(getErrorMessage(reason));
    }
  };

  return (
    <>
      <PageHeader title="Configuración" description={`Sesión de ${user?.email ?? ''}`} />
      {error && <Alert type="error" showIcon title="No se pudo cargar la configuración" description={error} action={<Button onClick={() => void load()}>Reintentar</Button>} />}
      {!loaded && !error && <Spin className="block py-20" />}
      {loaded && (
        <Tabs
          activeKey={tab} onChange={key => navigate(`/settings/${key}`, { replace: true })}
          items={[
            { key: 'automation', label: 'Automatización', children: <AutomationTab live={live} settings={loaded.settings} inDocker={loaded.meta.inDocker} saveSettings={saveSettings} /> },
            { key: 'alerts', label: 'Alertas', children: <AlertsTab {...loaded} saveSettings={saveSettings} /> },
            { key: 'ups', label: 'UPS', children: <UpsTab live={live} /> },
          ]}
        />
      )}
      <Button className="md:!hidden" onClick={logout}>Cerrar sesión</Button>
    </>
  );
}
