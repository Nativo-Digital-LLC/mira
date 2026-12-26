import { Alert } from 'antd';
import { Link } from 'react-router-dom';
import type { LiveUps } from '../hooks/useLiveUps';
import { formatDateTime } from '../lib/ups';

/** Warns whenever the readings on screen are missing or out of date. */
export function ConnectionBanner({ live }: { live: LiveUps }) {
  const { isServerReachable, upsList, selected, snapshot } = live;
  if (isServerReachable === false) {
    return <Alert type="error" showIcon title="Sin conexión con Mira" description="Los datos en pantalla pueden estar desactualizados. Reintentando…" />;
  }
  if (upsList?.length === 0) {
    return <Alert type="info" showIcon title="Aún no hay ningún UPS" description={<Link className="underline" to="/settings/ups">Añade el primero en Configuración</Link>} />;
  }
  if (selected && !selected.enabled) {
    return <Alert type="warning" showIcon title={`${selected.name} está deshabilitado`} description="Mira no lo está vigilando." />;
  }
  if (snapshot && !snapshot.connected) {
    const detail = snapshot.lastSeen ? `Última lectura: ${formatDateTime(snapshot.lastSeen)}. El estado real se desconoce.` : 'Todavía no se ha recibido ninguna lectura.';
    return <Alert type="error" showIcon title="Sin comunicación con el UPS" description={detail} />;
  }
  return null;
}
