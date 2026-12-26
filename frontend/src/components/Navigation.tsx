import { ChartLine, LayoutDashboard, List, LogOut, Menu, type LucideIcon } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/auth';
import type { LiveUps } from '../hooks/useLiveUps';
import { useNow } from '../hooks/useNow';
import { Logo } from './Logo';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu';
import { NativeSelect, NativeSelectOption } from './ui/native-select';

const DAY_MS = 24 * 60 * 60_000;

const LINKS: { to: string; label: string; /** Shown in the bottom bar of small screens */ icon?: LucideIcon }[] = [
  { to: '/dashboard', label: 'Resumen', icon: LayoutDashboard },
  { to: '/battery', label: 'Batería' },
  { to: '/power', label: 'Energía' },
  { to: '/history', label: 'Historial', icon: ChartLine },
  { to: '/events', label: 'Eventos', icon: List },
  { to: '/settings', label: 'Configuración' },
];

function CriticalBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="rounded-sm bg-destructive px-1.5 text-sm font-semibold text-destructive-foreground" title="Eventos críticos en las últimas 24 horas">
      {count > 99 ? '99+' : count}<span className="sr-only"> críticos en 24 horas</span>
    </span>
  );
}

/** Main navigation: top bar, or a bottom bar on small screens. */
export function Navigation({ live }: { live: LiveUps }) {
  const { logout } = useAuth();
  const { pathname } = useLocation();
  const now = useNow(60_000);
  const criticalCount = (live.events.items ?? []).filter(event => event.severity === 'critical' && now - event.timestamp < DAY_MS).length;
  const inMenu = LINKS.filter(link => !link.icon);
  const isInMenu = inMenu.some(link => pathname.startsWith(link.to));
  const mobileItem = (isActive: boolean) => `flex h-16 flex-col items-center justify-center gap-1 text-sm font-medium ${isActive ? '' : 'text-muted-foreground'}`;

  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex max-w-[1440px] items-center gap-8 px-5 max-lg:py-2 md:px-8">
          <Link to="/dashboard" aria-label="Mira, ir al resumen" className="flex min-h-11 items-center"><Logo /></Link>
          <nav aria-label="Principal" className="hidden min-w-0 flex-1 gap-5 overflow-x-auto lg:flex xl:gap-7">
            {LINKS.map(({ to, label }) => (
              <NavLink
                key={to} to={to}
                className={({ isActive }) => `flex h-16 items-center gap-2 border-b-2 font-medium whitespace-nowrap -outline-offset-2 transition-colors ${
                  isActive ? 'border-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
              >
                {label}{to === '/events' && <CriticalBadge count={criticalCount} />}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            {live.selected && live.upsList && live.upsList.length > 1 && (
              <NativeSelect aria-label="UPS" className="max-w-48 truncate" value={live.selected.id} onChange={event => live.select(Number(event.target.value))}>
                {live.upsList.map(ups => <NativeSelectOption key={ups.id} value={ups.id}>{ups.name}</NativeSelectOption>)}
              </NativeSelect>
            )}
            <Button variant="outline" size="icon" className="hidden lg:inline-flex" aria-label="Cerrar sesión" title="Cerrar sesión" onClick={logout}><LogOut aria-hidden /></Button>
          </div>
        </div>
      </header>

      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
        {LINKS.map(({ to, label, icon: Icon }) => Icon && (
          <NavLink key={to} to={to} className={({ isActive }) => mobileItem(isActive)}>
            <span className="relative">
              <Icon size={22} strokeWidth={1.75} aria-hidden />
              {to === '/events' && criticalCount > 0 && <span className="absolute -top-1 -right-1.5 size-2.5 rounded-full bg-destructive"><span className="sr-only">{criticalCount} críticos en 24 horas</span></span>}
            </span>
            {label}
          </NavLink>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger className={mobileItem(isInMenu)}><Menu size={22} strokeWidth={1.75} aria-hidden />Más</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            {inMenu.map(({ to, label }) => <DropdownMenuItem key={to} asChild><Link to={to}>{label}</Link></DropdownMenuItem>)}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={logout}>Cerrar sesión</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </>
  );
}
