import { Alert, Form, Input } from 'antd';
import type { ReactNode } from 'react';

interface AuthLayoutProps {
  title: string;
  description: string;
  error?: string | null;
  children: ReactNode;
}

/** Centered panel shared by the screens without a session. */
export function AuthLayout({ title, description, error, children }: AuthLayoutProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 font-body text-on-background">
      <div className="w-full max-w-sm rounded border border-surface-container-highest bg-surface-container-low p-6">
        <img src="/logo.svg" alt="Mira" className="mb-6 h-10" />
        <h1 className="font-headline text-xl font-semibold">{title}</h1>
        <p className="mb-6 mt-1 text-sm text-muted">{description}</p>
        {error && <Alert type="error" showIcon title={error} className="!mb-4" />}
        {children}
      </div>
    </main>
  );
}

export function EmailField() {
  return (
    <Form.Item name="email" label="Correo" rules={[{ required: true, message: 'Escribe tu correo' }, { type: 'email', message: 'El correo no es válido' }]}>
      <Input type="email" autoComplete="username" />
    </Form.Item>
  );
}

/** New password with its confirmation. */
export function NewPasswordFields() {
  return (
    <>
      <Form.Item name="password" label="Contraseña" extra="Mínimo 8 caracteres" rules={[{ required: true, message: 'Escribe una contraseña' }, { min: 8, message: 'Usa al menos 8 caracteres' }]}>
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Form.Item
        name="confirm" label="Repite la contraseña" dependencies={['password']}
        rules={[{ required: true, message: 'Repite la contraseña' }, ({ getFieldValue }) => ({
          validator: (_, value) => (!value || value === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('Las contraseñas no coinciden'))),
        })]}
      >
        <Input.Password autoComplete="new-password" />
      </Form.Item>
    </>
  );
}
