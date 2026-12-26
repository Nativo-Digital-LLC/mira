import { Navigate } from 'react-router-dom';
import { PasswordField } from '../../components/Field';
import { PendingButton } from '../../components/PendingButton';
import { useAuth, type User } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { readForm } from '../../lib/form';
import { AuthLayout, EmailField } from './AuthLayout';

export function Login() {
  const { login, isSetup, token } = useAuth();
  const { submit, isPending, error } = useSubmit(async (values: Record<string, string>) => {
    const session = await apiPost<{ token: string; user: User }>('/api/auth/login', values);
    login(session.token, session.user);
  });

  if (isSetup === false) return <Navigate to="/setup" replace />;
  if (token) return <Navigate to="/dashboard" replace />;
  return (
    <AuthLayout title="Iniciar sesión" description="Accede al panel de Mira" error={error} link={{ to: '/forgot-password', label: 'Olvidé mi contraseña' }}>
      <form className="space-y-5" onSubmit={event => void submit(readForm(event))}>
        <EmailField />
        <PasswordField label="Contraseña" name="password" autoComplete="current-password" required />
        <PendingButton type="submit" className="w-full" isPending={isPending}>Entrar</PendingButton>
      </form>
    </AuthLayout>
  );
}
