import { useState } from 'react';

/** Which dropdown of a group is open: opening one closes the last. */
export function useOneOpen(first: string | null) {
  const [open, setOpen] = useState(first);
  return (name: string) => ({
    open: open === name,
    toggle: () => {
      setOpen((past) => {
        if (past === name) return null;
        return name;
      });
    },
  });
}
