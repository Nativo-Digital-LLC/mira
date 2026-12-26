import type { ReactNode } from 'react';
import { Notice } from '../../components/Notice';
import { PendingButton } from '../../components/PendingButton';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { useSubmit } from '../../hooks/useSubmit';
import { readForm } from '../../lib/form';

interface FormModalProps {
  title: string;
  /** Receives the fields as text */
  onSubmit: (values: Record<string, string>) => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}

/** Edit dialog. Mount it only while open, so every form starts clean. */
export function FormModal({ title, onSubmit, onClose, children }: FormModalProps) {
  const { submit, isPending, error } = useSubmit(onSubmit);
  return (
    <Dialog open onOpenChange={isOpen => { if (!isOpen) onClose(); }}>
      <DialogContent className="sm:max-w-2xl" aria-describedby={undefined} onInteractOutside={event => event.preventDefault()}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form className="space-y-5" onSubmit={event => void submit(readForm(event))}>
          {children}
          {error && <Notice type="error" title={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <PendingButton type="submit" isPending={isPending}>Guardar</PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
