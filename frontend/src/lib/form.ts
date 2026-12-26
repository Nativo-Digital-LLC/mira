import type { FormEvent } from 'react';

/** Stops the page reload and returns the named fields as text. Switches are present only when on; disabled fields are left out. */
export function readForm(event: FormEvent<HTMLFormElement>): Record<string, string> {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
}
