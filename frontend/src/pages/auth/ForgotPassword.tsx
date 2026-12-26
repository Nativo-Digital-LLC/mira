import { Alert, Button, Form } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { AuthLayout, EmailField } from './AuthLayout';

export function ForgotPassword() {
  const [isSent, setSent] = useState(false);
  const { submit, isPending, error } = useSubmit(async (values: { email: string }) => {
    await apiPost('/api/auth/forgot-password', values);
    setSent(true);
  });
  return (
    <AuthLayout title="Recuperar contraseña" description="Te enviaremos un enlace por correo" error={error}>
      {isSent ? (
        <Alert type="info" showIcon title="Revisa tu correo" description="Si la cuenta existe, recibirás un enlace que caduca en 1 hora. Si no llega, Mira puede no tener configurados el correo o su dirección pública." />
      ) : (
        <Form layout="vertical" onFinish={submit} requiredMark={false}>
          <EmailField />
          <Button type="primary" htmlType="submit" block loading={isPending}>Enviar enlace</Button>
        </Form>
      )}
      <Link to="/login" className="mt-4 block text-center text-sm text-primary underline">Volver a iniciar sesión</Link>
    </AuthLayout>
  );
}
