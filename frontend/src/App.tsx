import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ConnectionBanner } from './components/ConnectionBanner';
import { CrashScreen } from './components/CrashScreen';
import { Navigation } from './components/Navigation';
import { Loading } from './components/Notice';
import { RequireAuth } from './components/RequireAuth';
import { Toaster } from './components/ui/sonner';
import { AuthProvider } from './contexts/AuthProvider';
import { useAuth } from './contexts/auth';
import { useLiveUps } from './hooks/useLiveUps';
import { renewSubscription } from './lib/push';
import { describeStatus } from './lib/ups';
import { ForgotPassword } from './pages/auth/ForgotPassword';
import { Login } from './pages/auth/Login';
import { ResetPassword } from './pages/auth/ResetPassword';
import { Setup } from './pages/auth/Setup';
import { BatteryPage } from './pages/BatteryPage';
import { EventsPage } from './pages/EventsPage';
import { PowerPage } from './pages/PowerPage';

// Charts and forms are the heaviest parts, so they load on demand
const Dashboard = lazy(() => import('./pages/Dashboard'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));

// Without HTTPS there are no service workers; Settings explains it
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Service worker:', error));
}

function MainLayout({ token }: { token: string }) {
  const live = useLiveUps(token);
  const { pathname } = useLocation();
  const data = live.snapshot?.data ?? null;
  useEffect(() => { renewSubscription().catch(error => console.warn('Push:', error)); }, []);
  return (
    <>
      <Navigation live={live} />
      <ConnectionBanner live={live} />
      {/* Screen readers hear it when the power goes out, on any page */}
      <p role="status" className="sr-only">{live.selected && live.snapshot && `${live.selected.name}: ${describeStatus(live.snapshot)[0]}`}</p>
      <main className="mx-auto max-w-[1440px] space-y-8 px-5 pt-6 pb-28 md:space-y-10 md:px-8 md:pt-10 lg:pb-12">
        <CrashScreen key={pathname.split('/')[1]}>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/dashboard" element={<Dashboard ups={live.selected} snapshot={live.snapshot} history={live.history} events={live.events} onRetry={live.refresh} />} />
              <Route path="/battery" element={<BatteryPage ups={live.selected} data={data} />} />
              <Route path="/power" element={<PowerPage ups={live.selected} data={data} />} />
              <Route path="/history" element={<HistoryPage key={live.selected?.id} upsId={live.selected?.id} data={data} recent={live.history} onRetry={live.refresh} />} />
              <Route path="/events" element={<EventsPage events={live.events} onRetry={live.refresh} />} />
              <Route path="/settings/:tab?" element={<SettingsPage live={live} />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </CrashScreen>
      </main>
    </>
  );
}

function PrivateArea() {
  const { token } = useAuth();
  return token && <MainLayout token={token} />;
}

function App() {
  return (
    <CrashScreen>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/setup" element={<Setup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route element={<RequireAuth />}>
              <Route path="/*" element={<PrivateArea />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <Toaster position="top-center" />
      </AuthProvider>
    </CrashScreen>
  );
}

export default App;
