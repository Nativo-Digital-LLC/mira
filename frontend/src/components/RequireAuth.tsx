import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/auth';
import { Loading } from './Notice';
import { Button } from './ui/button';

/** Lets signed-in users through and sends the rest to setup or login. */
export function RequireAuth() {
  const { token, isSetup, setupError, checkSetupStatus } = useAuth();

  if (isSetup === null) {
    return (
      <main className="flex min-h-screen items-center justify-center p-5">
        {setupError ? (
          <div role="alert" className="max-w-md space-y-4 text-center">
            <h1 className="text-3xl font-semibold">No se pudo contactar con Mira</h1>
            <p className="text-muted-foreground">{setupError}</p>
            <Button onClick={() => void checkSetupStatus()}>Reintentar</Button>
          </div>
        ) : <Loading />}
      </main>
    );
  }
  if (!isSetup) return <Navigate to="/setup" replace />;
  if (!token) return <Navigate to="/login" replace />;
  return <Outlet />;
}
