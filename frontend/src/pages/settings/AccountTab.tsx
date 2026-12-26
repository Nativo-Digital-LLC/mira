import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PasswordField } from '../../components/Field';
import { Notice } from '../../components/Notice';
import { PendingButton } from '../../components/PendingButton';
import { useAuth } from '../../contexts/auth';
import { useSubmit } from '../../hooks/useSubmit';
import { apiPost } from '../../lib/api';
import { readForm } from '../../lib/form';
import { NewPasswordFields } from '../auth/AuthLayout';

/** Password and open sessions of the administrator. */
export function AccountTab() {
  const { user, login } = useAuth();
  const [isConfirming, setConfirming] = useState(false);
  const [changeCount, setChangeCount] = useState(0);
  // The server closes every session and opens a new one for this browser
  const renewSession = async (path: string, body?: unknown) => {
    const { token } = await apiPost<{ token: string }>(path, body);
    login(token, user!);
  };
  const change = useSubmit(async ({ current, password }: Record<string, string>) => {
    await renewSession('/api/auth/change-password', { current, password });
    setChangeCount(count => count + 1);
    toast.success('Contraseña cambiada. Se cerraron las demás sesiones');
  });
  const revoke = useSubmit(async () => {
    await renewSession('/api/auth/revoke-sessions');
    toast.success('Se cerraron las demás sesiones');
  });
  return (
    <div className="max-w-xl space-y-10">
      <section aria-labelledby="password-title">
        <h2 id="password-title" className="mb-4 text-xl font-semibold">Cambiar la contraseña</h2>
        <form key={changeCount} className="space-y-5" onSubmit={event => void change.submit(readForm(event))}>
          <PasswordField label="Contraseña actual" name="current" autoComplete="current-password" required />
          <NewPasswordFields />
          {change.error && <Notice type="error" title={change.error} />}
          <PendingButton type="submit" isPending={change.isPending}>Cambiar contraseña</PendingButton>
        </form>
      </section>
      <section aria-labelledby="sessions-title" className="space-y-4">
        <div>
          <h2 id="sessions-title" className="text-xl font-semibold">Sesiones abiertas</h2>
          <p className="mt-1 text-muted-foreground">Cada sesión dura 7 días. Ciérralas si perdiste un equipo o entraste en uno ajeno.</p>
        </div>
        {revoke.error && <Notice type="error" title={revoke.error} />}
        <PendingButton variant="outline" isPending={revoke.isPending} onClick={() => setConfirming(true)}>Cerrar las demás sesiones</PendingButton>
      </section>
      <ConfirmDialog
        confirmation={isConfirming ? {
          title: '¿Cerrar las demás sesiones?', description: 'Los otros navegadores tendrán que iniciar sesión de nuevo. Este seguirá abierto.', action: 'Cerrar sesiones',
          run: () => void revoke.submit(undefined),
        } : null}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
