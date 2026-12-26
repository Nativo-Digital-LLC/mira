import { Navigate } from 'react-router-dom';
import { TextField } from '../../components/Field';
import { PendingButton } from '../../components/PendingButton';
import { useAuth } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { readForm } from '../../lib/form';
import { AuthLayout, EmailField, NewPasswordFields } from './AuthLayout';

export function Setup() {
  const { isSetup, checkSetupStatus } = useAuth();
  const { submit, isPending, error } = useSubmit(async (values: Record<string, string>) => {
    await apiPost('/api/auth/setup', values);
    await checkSetupStatus();
  });

  if (isSetup) return <Navigate to="/login" replace />;
  return (
    <AuthLayout title="Primer inicio" description="Crea la cuenta de administración" error={error}>
      <form className="space-y-5" onSubmit={event => void submit(readForm(event))}>
        <TextField label="Código de instalación" name="code" autoComplete="off" required help="Está en el registro de Mira. En Docker: docker logs y el nombre del contenedor." />
        <EmailField />
        <NewPasswordFields />
        <PendingButton type="submit" className="w-full" isPending={isPending}>Crear cuenta</PendingButton>
      </form>
    </AuthLayout>
  );
}
