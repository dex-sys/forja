import { describe, expect, it } from 'vitest';
import { isRestoringFocus, restoreFocus } from './focus-restore';

/** Just enough of an element for restoreFocus: a focus() that runs the given check. */
const element = (focus: () => void) => ({ focus }) as unknown as HTMLElement;

describe('restoreFocus', () => {
  it('marks the focus move as a restore while it happens, and only then', () => {
    const seen: boolean[] = [];
    expect(isRestoringFocus()).toBe(false);
    restoreFocus(element(() => seen.push(isRestoringFocus())));
    expect(seen).toEqual([true]);
    expect(isRestoringFocus()).toBe(false);
  });

  it('clears the mark even if focusing throws', () => {
    expect(() => {
      restoreFocus(
        element(() => {
          throw new Error('gone');
        }),
      );
    }).toThrow('gone');
    expect(isRestoringFocus()).toBe(false);
  });

  it('counts nested restores: the mark stays until the outer one ends', () => {
    const seen: boolean[] = [];
    restoreFocus(
      element(() => {
        restoreFocus(element(() => seen.push(isRestoringFocus())));
        seen.push(isRestoringFocus());
      }),
    );
    expect(seen).toEqual([true, true]);
    expect(isRestoringFocus()).toBe(false);
  });
});
