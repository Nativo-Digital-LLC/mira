import { Alert, Form, Modal, type FormInstance } from 'antd';
import type { ReactNode } from 'react';
import { useSubmit } from '../../hooks/useSubmit';

interface FormModalProps<T> {
  title: string;
  form: FormInstance<T>;
  initialValues: Partial<T>;
  onSubmit: (values: T) => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}

/** Edit dialog. Mount it only while open, so every form starts clean. */
export function FormModal<T extends object>({ title, form, initialValues, onSubmit, onClose, children }: FormModalProps<T>) {
  const { submit, isPending, error } = useSubmit(onSubmit);
  return (
    <Modal open title={title} width={600} okText="Guardar" cancelText="Cancelar" confirmLoading={isPending} onOk={form.submit} onCancel={onClose}>
      <Form<T> form={form} layout="vertical" initialValues={initialValues} onFinish={submit} className="!mt-4">
        {children}
        {error && <Alert type="error" showIcon title={error} />}
      </Form>
    </Modal>
  );
}
