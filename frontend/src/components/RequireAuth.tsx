import { Button, Result, Spin } from 'antd';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/auth';

/** Lets signed-in users through and sends the rest to setup or login. */
export function RequireAuth() {
  const { token, isSetup, setupError, checkSetupStatus } = useAuth();

  if (isSetup === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        {setupError ? (
          <Result
            status="warning"
            title="No se pudo contactar con Mira"
            subTitle={setupError}
            extra={<Button type="primary" onClick={() => void checkSetupStatus()}>Reintentar</Button>}
          />
        ) : <Spin size="large" />}
      </div>
    );
  }
  if (!isSetup) return <Navigate to="/setup" replace />;
  if (!token) return <Navigate to="/login" replace />;
  return <Outlet />;
}
