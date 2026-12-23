// Alt alone, pressed and released, goes to the menu bar (S2-23). Pure, so it is tested.

export type AltEvent =
  | {
      readonly type: 'keydown' | 'keyup';
      readonly key: string;
      readonly code: string;
      readonly ctrlKey: boolean;
      readonly shiftKey: boolean;
      readonly metaKey: boolean;
      readonly repeat: boolean;
    }
  /** A click, the wheel, or the window losing the focus: Alt was for something else. */
  | { readonly type: 'other' };

/**
 * Whether Alt is still on its own after `e` (`armed`), and whether this releases it (`fire`).
 * Some keyboards send AltGr as Alt or as Control+Alt: the right Alt and Alt with Control never
 * count. Alt released after Alt+Tab finds it disarmed.
 */
export function altKey(armed: boolean, e: AltEvent): { armed: boolean; fire: boolean } {
  if (e.type === 'other') return { armed: false, fire: false };
  const alone = e.key === 'Alt' && e.code !== 'AltRight' && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  if (e.type === 'keydown') {
    // A held Alt repeats: it stays as it was.
    return { armed: alone && (e.repeat ? armed : true), fire: false };
  }
  return { armed: false, fire: armed && alone };
}
