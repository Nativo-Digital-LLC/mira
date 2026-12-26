import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { LoadError, Loading } from '../../components/Notice';
import { PageHeader } from '../../components/Reading';
import { useAuth } from '../../contexts/auth';
import type { LiveUps } from '../../hooks/useLiveUps';
import { apiGet, apiPost, getErrorMessage } from '../../lib/api';
import { AccountTab } from './AccountTab';
import { AlertsTab } from './AlertsTab';
import { AutomationTab } from './AutomationTab';
import type { Meta, Settings } from './types';
import { UpsTab } from './UpsTab';

const TABS = [{ key: 'automation', label: 'Apagado automático' }, { key: 'alerts', label: 'Alertas' }, { key: 'ups', label: 'Equipos UPS' }, { key: 'account', label: 'Cuenta' }];
/** Never shown again once saved */
const SECRETS = ['resend_api_key', 'webhook_token'];
const SECRET_MASK = '••••';

interface LoadedSettings {
  settings: Settings;
  meta: Meta;
  alertTypes: string[];
}

/** Settings screen, with one tab per area. */
export default function SettingsPage({ live }: { live: LiveUps }) {
  const { tab = 'automation' } = useParams();
  const { user } = useAuth();
  const [loaded, setLoaded] = useState<LoadedSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => Promise.all([
    apiGet<Settings>('/api/settings'), apiGet<Meta>('/api/meta'), apiGet<string[]>('/api/alerts/types'),
  ]).then(
    ([settings, meta, alertTypes]) => { setError(null); setLoaded({ settings, meta, alertTypes }); },
    reason => setError(getErrorMessage(reason)),
  ), []);
  useEffect(() => { void load(); }, [load]);

  // Shown at once, and taken back if the server refuses
  const saveSettings = async (updates: Settings) => {
    const apply = (values: Settings) => setLoaded(previous => previous && { ...previous, settings: { ...previous.settings, ...values } });
    const before = Object.fromEntries(Object.keys(updates).map(key => [key, loaded?.settings[key] ?? '']));
    apply(Object.fromEntries(Object.entries(updates).map(([key, value]) => [key, SECRETS.includes(key) && value ? SECRET_MASK : value])));
    try {
      await apiPost('/api/settings', updates);
      toast.success('Guardado', { id: 'settings' });
      return true;
    } catch (reason) {
      apply(before);
      toast.error(getErrorMessage(reason), { id: 'settings' });
      return false;
    }
  };

  if (!TABS.some(({ key }) => key === tab)) return <Navigate to="/settings/automation" replace />;

  return (
    <>
      <PageHeader title="Configuración"><p className="break-all text-muted-foreground">Sesión de {user?.email}</p></PageHeader>
      <nav aria-label="Secciones de configuración" className="flex gap-5 overflow-x-auto border-b md:gap-7">
        {TABS.map(({ key, label }) => (
          <Link
            key={key} to={`/settings/${key}`} replace aria-current={tab === key ? 'page' : undefined}
            className={`flex h-12 shrink-0 items-center border-b-2 font-medium -outline-offset-2 transition-colors ${tab === key ? 'border-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === 'account' && <AccountTab />}
      {error && tab !== 'account' && <LoadError title="No se pudo cargar la configuración" error={error} onRetry={load} />}
      {!loaded && !error && tab !== 'account' && <Loading />}
      {loaded && tab === 'automation' && <AutomationTab live={live} settings={loaded.settings} inDocker={loaded.meta.inDocker} saveSettings={saveSettings} />}
      {loaded && tab === 'alerts' && <AlertsTab {...loaded} saveSettings={saveSettings} />}
      {loaded && tab === 'ups' && <UpsTab live={live} />}
    </>
  );
}
