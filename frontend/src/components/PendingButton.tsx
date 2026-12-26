import { LoaderCircle } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from './ui/button';

/** Button that shows progress and ignores clicks while its action runs. */
export function PendingButton({ isPending, children, onClick, ...props }: ComponentProps<typeof Button> & { isPending: boolean }) {
  // Not `disabled`, which would throw the keyboard focus away
  return (
    <Button {...props} aria-disabled={isPending || undefined} aria-busy={isPending} onClick={isPending ? event => event.preventDefault() : onClick}>
      {isPending && <LoaderCircle className="animate-spin" aria-hidden />}{children}
    </Button>
  );
}
