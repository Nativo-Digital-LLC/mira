import { useState } from 'react';
import { Notice } from '../../components/Notice';
import { PendingButton } from '../../components/PendingButton';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { readForm } from '../../lib/form';
import { AuthLayout, EmailField } from './AuthLayout';

export function ForgotPassword() {
  const [isSent, setSent] = useState(false);
  const { submit, isPending, error } = useSubmit(async (values: Record<string, string>) => {
    await apiPost('/api/auth/forgot-password', values);
    setSent(true);
  });
  return (
    <AuthLayout title="Recuperar contraseña" description="Te enviaremos un enlace por correo" error={error} link={{ to: '/login', label: 'Volver a iniciar sesión' }}>
      {isSent ? (
        <Notice type="info" title="Revisa tu correo">Si la cuenta existe, recibirás un enlace que caduca en 1 hora. Si no llega, Mira puede no tener configurados el correo o su dirección pública.</Notice>
      ) : (
        <form className="space-y-5" onSubmit={event => void submit(readForm(event))}>
          <EmailField />
          <PendingButton type="submit" className="w-full" isPending={isPending}>Enviar enlace</PendingButton>
        </form>
      )}
    </AuthLayout>
  );
}
