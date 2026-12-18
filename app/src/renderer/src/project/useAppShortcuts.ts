import { useEffect } from 'react';

/** Ctrl+O opens a file from anywhere in the window. */
export function useOpenShortcut(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void window.forja.project.openDialog();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}

/**
 * Ctrl+N and Ctrl+P open go to class or symbol (S2-05), from anywhere while an APK is open. Caught
 * on the way down, before the editor and the tree see the keys.
 */
export function useGoToShortcut(open: { readonly current: (() => void) | null }): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if ((key !== 'n' && key !== 'p') || !open.current) return;
      e.preventDefault();
      e.stopPropagation();
      open.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
}
