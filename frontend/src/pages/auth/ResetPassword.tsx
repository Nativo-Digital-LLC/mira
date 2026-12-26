import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PendingButton } from '../../components/PendingButton';
import { useAuth } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { readForm } from '../../lib/form';
import { AuthLayout, NewPasswordFields } from './AuthLayout';

export function ResetPassword() {
  const [searchParams] = useSearchParams();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const token = searchParams.get('token');
  const { submit, isPending, error } = useSubmit(async ({ password }: Record<string, string>) => {
    await apiPost('/api/auth/reset-password', { token, password });
    logout();
    toast.success('Contraseña actualizada');
    navigate('/login', { replace: true });
  });
  return (
    <AuthLayout
      title="Nueva contraseña" description="Se cerrarán las sesiones abiertas" error={token ? error : 'El enlace está incompleto. Pide uno nuevo.'}
      link={{ to: '/login', label: 'Volver a iniciar sesión' }}
    >
      {token && (
        <form className="space-y-5" onSubmit={event => void submit(readForm(event))}>
          <NewPasswordFields />
          <PendingButton type="submit" className="w-full" isPending={isPending}>Guardar contraseña</PendingButton>
        </form>
      )}
    </AuthLayout>
  );
}
