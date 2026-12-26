import { App, Button, Form } from 'antd';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { AuthLayout, NewPasswordFields } from './AuthLayout';

export function ResetPassword() {
  const [searchParams] = useSearchParams();
  const { logout } = useAuth();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const token = searchParams.get('token');
  const { submit, isPending, error } = useSubmit(async ({ password }: { password: string }) => {
    await apiPost('/api/auth/reset-password', { token, password });
    logout();
    message.success('Contraseña actualizada');
    navigate('/login', { replace: true });
  });
  return (
    <AuthLayout title="Nueva contraseña" description="Se cerrarán las sesiones abiertas" error={token ? error : 'El enlace está incompleto. Pide uno nuevo.'}>
      {token && (
        <Form layout="vertical" onFinish={submit} requiredMark={false}>
          <NewPasswordFields />
          <Button type="primary" htmlType="submit" block loading={isPending}>Guardar contraseña</Button>
        </Form>
      )}
      <Link to="/login" className="mt-4 block text-center text-sm text-primary underline">Volver a iniciar sesión</Link>
    </AuthLayout>
  );
}
