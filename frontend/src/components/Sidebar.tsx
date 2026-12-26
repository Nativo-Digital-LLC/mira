import { Select } from 'antd';
import { BarChart3, BatteryCharging, History, LayoutDashboard, LogOut, Settings, TriangleAlert, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../contexts/auth';
import type { LiveUps } from '../hooks/useLiveUps';
import { useNow } from '../hooks/useNow';
import { formatStatus } from '../lib/ups';

const DAY_MS = 24 * 60 * 60_000;

const LINKS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/dashboard', label: 'Resumen', icon: LayoutDashboard },
  { to: '/battery', label: 'Batería', icon: BatteryCharging },
  { to: '/power', label: 'Energía', icon: BarChart3 },
  { to: '/history', label: 'Historial', icon: History },
  { to: '/events', label: 'Eventos', icon: TriangleAlert },
  { to: '/settings', label: 'Configuración', icon: Settings },
];

function getStatusText({ isServerReachable, snapshot }: LiveUps): string {
  if (isServerReachable === false) return 'Sin conexión';
  if (!snapshot?.data) return 'Sin datos';
  return snapshot.connected ? formatStatus(snapshot.data.STATUS) : 'Sin comunicación';
}

/** Lets the user choose which UPS to look at. Hidden when there is only one. */
export function UpsSelector({ live, className }: { live: LiveUps; className?: string }) {
  if (!live.selected || !live.upsList || live.upsList.length < 2) return null;
  return (
    <Select
      aria-label="UPS" className={className} value={live.selected.id} onChange={live.select}
      options={live.upsList.map(ups => ({ value: ups.id, label: ups.name }))}
    />
  );
}

/** Main navigation: side column on desktop, bottom bar on mobile. */
export function Sidebar({ live }: { live: LiveUps }) {
  const { logout } = useAuth();
  const now = useNow(60_000);
  const criticalCount = live.events.filter(event => event.severity === 'critical' && now - event.timestamp < DAY_MS).length;
  const badge = criticalCount > 0 && (
    <span className="rounded bg-error px-1.5 text-xs font-semibold text-on-error" title="Eventos críticos en las últimas 24 horas">
      {criticalCount > 99 ? '99+' : criticalCount}
      <span className="sr-only"> críticos en 24 horas</span>
    </span>
  );

  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-surface-container-highest bg-surface-container-low py-5 md:flex">
        <div className="mb-6 space-y-3 px-5">
          <img src="/logo.svg" alt="Mira" className="h-8" />
          <p className="text-sm text-muted">{getStatusText(live)}</p>
          <UpsSelector live={live} className="w-full" />
        </div>
        <nav aria-label="Principal" className="flex-1">
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to} to={to}
              className={({ isActive }) => `flex items-center gap-3 border-l-2 px-5 py-2.5 text-sm font-medium transition-colors ${
                isActive ? 'border-primary bg-surface-container text-primary' : 'border-transparent text-muted hover:bg-surface-container hover:text-on-surface'}`}
            >
              <Icon size={18} aria-hidden /> <span className="flex-1">{label}</span> {to === '/events' && badge}
            </NavLink>
          ))}
        </nav>
        <button type="button" onClick={logout} className="mx-5 flex items-center gap-3 rounded px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface-container hover:text-on-surface">
          <LogOut size={18} aria-hidden /> Cerrar sesión
        </button>
      </aside>

      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 flex border-t border-surface-container-highest bg-surface-container-low pb-[env(safe-area-inset-bottom)] md:hidden">
        {LINKS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to} to={to} aria-label={to === '/events' && criticalCount ? `${label}, ${criticalCount} críticos` : label}
            className={({ isActive }) => `relative flex h-14 flex-1 items-center justify-center ${isActive ? 'text-primary' : 'text-muted'}`}
          >
            <Icon size={22} aria-hidden />
            {to === '/events' && criticalCount > 0 && <span className="absolute right-1/4 top-3 h-2 w-2 rounded bg-error" />}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
