import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from './ui/button';
import type { LiveUps } from '../hooks/useLiveUps';
import { formatDateTime } from '../lib/ups';

function Banner({ isError, title, children }: { isError?: boolean; title: string; children?: ReactNode }) {
  return (
    <div role={isError ? 'alert' : 'status'} className={isError ? 'bg-destructive text-destructive-foreground' : 'border-b bg-card'}>
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3 md:px-8">
        <strong className="font-semibold">{title}</strong>
        {children}
      </div>
    </div>
  );
}

/** Warns whenever the readings on screen are missing or out of date. */
export function ConnectionBanner({ live }: { live: LiveUps }) {
  const { isServerReachable, upsList, upsListError, selected, snapshot } = live;
  if (isServerReachable === false) {
    return <Banner isError title="Sin conexión con Mira. Los datos en pantalla pueden estar desactualizados."><span>Reintentando…</span></Banner>;
  }
  if (!upsList && upsListError) {
    return <Banner isError title={`No se pudo cargar la lista de UPS: ${upsListError}`}><Button variant="secondary" onClick={() => void live.reload()}>Reintentar</Button></Banner>;
  }
  if (upsList?.length === 0) {
    return <Banner title="Aún no hay ningún UPS"><Link className="flex min-h-11 items-center underline" to="/settings/ups">Añade el primero en Configuración</Link></Banner>;
  }
  if (selected && !selected.enabled) return <Banner title={`${selected.name} está deshabilitado. Mira no lo está vigilando.`} />;
  if (snapshot?.isShuttingDown) {
    return (
      <Banner isError title={`Mira está apagando los equipos de ${selected?.name ?? 'este UPS'}.`}>
        {snapshot.connected ? <Link className="flex min-h-11 items-center underline" to="/events">Ver el avance en Eventos</Link> : <span>No puede leer el UPS, pero el apagado que ya empezó continúa.</span>}
      </Banner>
    );
  }
  if (snapshot && !snapshot.connected) {
    return (
      <Banner isError title="Mira no puede leer el UPS. Mientras tanto, un corte no iniciará ningún apagado.">
        <span>{snapshot.lastSeen ? `Última lectura: ${formatDateTime(snapshot.lastSeen)}` : 'Todavía no se ha recibido ninguna lectura'}</span>
      </Banner>
    );
  }
  return null;
}
