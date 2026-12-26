import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PasswordField, TextField } from '../../components/Field';
import { Logo } from '../../components/Logo';
import { Notice } from '../../components/Notice';
import { usePageTitle } from '../../hooks/usePageTitle';

interface AuthLayoutProps {
  title: string;
  description: string;
  error?: string | null;
  link?: { to: string; label: string };
  children: ReactNode;
}

/** Centered column shared by the screens without a session. */
export function AuthLayout({ title, description, error, link, children }: AuthLayoutProps) {
  usePageTitle(title);
  return (
    <main className="flex min-h-dvh items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm">
        <Logo className="mb-8 text-3xl" />
        <h1 className="text-3xl font-semibold">{title}</h1>
        <p className="mt-1 mb-6 text-muted-foreground">{description}</p>
        {error && <div className="mb-6"><Notice type="error" title={error} /></div>}
        {children}
        {link && <Link to={link.to} className="mx-auto mt-4 flex min-h-11 w-fit items-center underline">{link.label}</Link>}
      </div>
    </main>
  );
}

export function EmailField() {
  return <TextField label="Correo" name="email" type="email" autoComplete="username" required />;
}

function checkMatch(event: FormEvent<HTMLDivElement>) {
  const [password, confirm] = event.currentTarget.querySelectorAll('input');
  confirm.setCustomValidity(password.value === confirm.value ? '' : 'Las contraseñas no coinciden');
}

/** New password with its confirmation. */
export function NewPasswordFields() {
  return (
    <div className="space-y-5" onInput={checkMatch}>
      <PasswordField label="Contraseña nueva" name="password" help="Mínimo 8 caracteres" autoComplete="new-password" minLength={8} required />
      <PasswordField label="Repite la contraseña" autoComplete="new-password" required />
    </div>
  );
}
