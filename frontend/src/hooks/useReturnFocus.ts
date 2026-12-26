import { useState } from 'react';

function findOpener(): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null;
  // The item of a menu disappears with it, so the focus goes to the button that opened the menu
  const menu = active?.closest('[role=menu]');
  return menu ? document.getElementById(menu.getAttribute('aria-labelledby') ?? '') : active;
}

/** Returns the focus to whatever opened a dialog. Radix only does it for dialogs that have their own trigger. */
export function useReturnFocus() {
  const [opener] = useState(findOpener);
  return (event: Event) => {
    event.preventDefault();
    opener?.focus();
  };
}
