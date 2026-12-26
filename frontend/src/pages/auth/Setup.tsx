import { Button, Form } from 'antd';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { AuthLayout, EmailField, NewPasswordFields } from './AuthLayout';

export function Setup() {
  const { isSetup, checkSetupStatus } = useAuth();
  const { submit, isPending, error } = useSubmit(async ({ email, password }: { email: string; password: string }) => {
    await apiPost('/api/auth/setup', { email, password });
    await checkSetupStatus();
  });

  if (isSetup) return <Navigate to="/login" replace />;
  return (
    <AuthLayout title="Primer inicio" description="Crea la cuenta de administración" error={error}>
      <Form layout="vertical" onFinish={submit} requiredMark={false}>
        <EmailField />
        <NewPasswordFields />
        <Button type="primary" htmlType="submit" block loading={isPending}>Crear cuenta</Button>
      </Form>
    </AuthLayout>
  );
}
