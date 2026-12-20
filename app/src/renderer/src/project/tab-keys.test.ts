import { describe, expect, it } from 'vitest';
import { tabKeyOf } from './useAppShortcuts';

const press = (key: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {}) =>
  tabKeyOf({
    key,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    metaKey: mods.meta ?? false,
  });

describe('tab keys', () => {
  it('maps Ctrl+W, Ctrl+Tab and Ctrl+PgUp/PgDn, with Shift moving', () => {
    expect(press('w', { ctrl: true })).toBe('close');
    expect(press('W', { ctrl: true })).toBe('close');
    expect(press('Tab', { ctrl: true })).toBe('next');
    expect(press('Tab', { ctrl: true, shift: true })).toBe('previous');
    expect(press('PageDown', { ctrl: true })).toBe('next');
    expect(press('PageUp', { ctrl: true })).toBe('previous');
    expect(press('PageDown', { ctrl: true, shift: true })).toBe('moveRight');
    expect(press('PageUp', { ctrl: true, shift: true })).toBe('moveLeft');
  });

  it('leaves the other keys alone', () => {
    expect(press('w')).toBeNull();
    expect(press('Tab')).toBeNull();
    expect(press('PageDown')).toBeNull();
    expect(press('W', { ctrl: true, shift: true })).toBeNull();
    expect(press('w', { ctrl: true, alt: true })).toBeNull();
    expect(press('Tab', { ctrl: true, meta: true })).toBeNull();
    expect(press('n', { ctrl: true })).toBeNull();
  });
});
