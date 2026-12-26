import { App as AntdApp, ConfigProvider, Spin } from 'antd';
import esEs from 'antd/locale/es_ES';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ConnectionBanner } from './components/ConnectionBanner';
import { RequireAuth } from './components/RequireAuth';
import { Sidebar, UpsSelector } from './components/Sidebar';
import { AuthProvider } from './contexts/AuthProvider';
import { useAuth } from './contexts/auth';
import { useLiveUps } from './hooks/useLiveUps';
import { ForgotPassword } from './pages/auth/ForgotPassword';
import { Login } from './pages/auth/Login';
import { ResetPassword } from './pages/auth/ResetPassword';
import { Setup } from './pages/auth/Setup';
import { BatteryPage } from './pages/BatteryPage';
import { EventsPage } from './pages/EventsPage';
import { PowerPage } from './pages/PowerPage';
import { antdTheme } from './theme';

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
  const data = live.snapshot?.data ?? null;
  return (
    <div className="min-h-screen bg-background font-body text-on-background">
      <Sidebar live={live} />
      <main className="mx-auto max-w-7xl space-y-6 p-5 pb-24 md:ml-60 md:pb-8 lg:p-8">
        <div className="md:hidden"><UpsSelector live={live} className="w-full" /></div>
        <ConnectionBanner live={live} />
        <Suspense fallback={<Spin className="block py-20" />}>
          <Routes>
            <Route path="/dashboard" element={<Dashboard ups={live.selected} snapshot={live.snapshot} history={live.history} />} />
            <Route path="/battery" element={<BatteryPage data={data} />} />
            <Route path="/power" element={<PowerPage data={data} />} />
            <Route path="/history" element={<HistoryPage key={live.selected?.id} upsId={live.selected?.id} data={data} recent={live.history} />} />
            <Route path="/events" element={<EventsPage events={live.events} />} />
            <Route path="/settings/:tab?" element={<SettingsPage live={live} />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}

function PrivateArea() {
  const { token } = useAuth();
  return token && <MainLayout token={token} />;
}

function App() {
  return (
    <ConfigProvider theme={antdTheme} locale={esEs}>
      <AntdApp>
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
        </AuthProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

export default App;
