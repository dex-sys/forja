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

/** What the tab keys do (S2-01). */
export type TabKey = 'close' | 'next' | 'previous' | 'moveLeft' | 'moveRight';

/** The tab key `e` is, if any: Ctrl+W, Ctrl+(Shift+)Tab, Ctrl+PgUp/PgDn and, with Shift, moving. */
export function tabKeyOf(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): TabKey | null {
  if (!e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case 'Tab':
      return e.shiftKey ? 'previous' : 'next';
    case 'PageDown':
      return e.shiftKey ? 'moveRight' : 'next';
    case 'PageUp':
      return e.shiftKey ? 'moveLeft' : 'previous';
    case 'w':
    case 'W':
      return e.shiftKey ? null : 'close';
    default:
      return null;
  }
}

/**
 * The tab keys (S2-01), from anywhere but a dialog or a menu, which keep the keys for themselves.
 * Caught on the way down, before the editor, the tree and the tab list see them. `on` says
 * whether it did anything: without a tab, the keys go on.
 */
export function useTabKeys(on: { readonly current: ((key: TabKey) => boolean) | null }): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = tabKeyOf(e);
      if (!key || !on.current) return;
      if (e.target instanceof Element && e.target.closest('[role=dialog], [role=menu]')) return;
      if (!on.current(key)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [on]);
}

/**
 * Ctrl+Shift+S switches the code on screen between Java and smali (S2-09, decision of the PO),
 * from anywhere but a dialog or a menu. Caught on the way down, before the editor. `on` says
 * whether it did anything: with no class open, the key goes on.
 */
export function useSwitchViewShortcut(on: { readonly current: (() => boolean) | null }): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== 's') return;
      if (!on.current) return;
      if (e.target instanceof Element && e.target.closest('[role=dialog], [role=menu]')) return;
      if (!on.current()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [on]);
}

/**
 * Ctrl+Shift+F opens global search or brings it to the front (S2-07), from anywhere but a dialog
 * or a menu. Caught on the way down, so the find bar's Ctrl+F never sees it.
 */
export function useSearchShortcut(open: { readonly current: (() => void) | null }): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return;
      if (!open.current) return;
      if (e.target instanceof Element && e.target.closest('[role=dialog], [role=menu]')) return;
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
