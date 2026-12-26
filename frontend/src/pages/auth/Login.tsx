import { Button, Form, Input } from 'antd';
import { Link, Navigate } from 'react-router-dom';
import { useAuth, type User } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { AuthLayout, EmailField } from './AuthLayout';

export function Login() {
  const { login, isSetup, token } = useAuth();
  const { submit, isPending, error } = useSubmit(async (values: { email: string; password: string }) => {
    const session = await apiPost<{ token: string; user: User }>('/api/auth/login', values);
    login(session.token, session.user);
  });

  if (isSetup === false) return <Navigate to="/setup" replace />;
  if (token) return <Navigate to="/dashboard" replace />;
  return (
    <AuthLayout title="Iniciar sesión" description="Accede al panel de Mira" error={error}>
      <Form layout="vertical" onFinish={submit} requiredMark={false}>
        <EmailField />
        <Form.Item name="password" label="Contraseña" rules={[{ required: true, message: 'Escribe tu contraseña' }]}>
          <Input.Password autoComplete="current-password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={isPending}>Entrar</Button>
      </Form>
      <Link to="/forgot-password" className="mt-4 block text-center text-sm text-primary underline">Olvidé mi contraseña</Link>
    </AuthLayout>
  );
}
