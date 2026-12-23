import { useEffect } from 'react';
import { overlayOpen } from '../shortcuts/overlay';
import { matches, type ShortcutId } from '../shortcuts/shortcuts';

/** Ctrl+O opens a file from anywhere in the window. */
export function useOpenShortcut(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matches(e, 'open') && !overlayOpen()) {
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
 * The shortcuts that act on the open project, from anywhere but a dialog or a menu. Each says
 * whether it did anything: without that, the keys go on.
 */
export type AppActions = Partial<Record<ShortcutId, () => boolean>>;

/** Caught on the way down, before the editor, the find bar and the tree see the keys. */
export function useActionShortcuts(actions: { readonly current: AppActions }): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const id = (Object.keys(actions.current) as ShortcutId[]).find((key) => matches(e, key));
      if (!id || overlayOpen()) return;
      if (actions.current[id]?.() !== true) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [actions]);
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
      if (overlayOpen() || !on.current(key)) return;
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
 * Ctrl+Q and F11 (S2-23): the window's keys, which work on any screen and over a dialog or menu.
 */
export function useWindowKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const exit = matches(e, 'exit');
      if (!exit && !matches(e, 'fullScreen')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      void (exit ? window.forja.window.close() : window.forja.window.toggleFullScreen());
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
}
