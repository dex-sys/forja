import { describe, expect, it } from 'vitest';
import {
  clampSize,
  sizeForKey,
  SPLITTER_LARGE_STEP,
  SPLITTER_STEP,
  type SplitterState,
} from './panel-splitter';

const sidebar: SplitterState = {
  size: 240,
  min: 160,
  max: 420,
  orientation: 'vertical',
  reversed: false,
  restoreTo: 300,
};

describe('panel splitter keys', () => {
  it('moves a vertical splitter with ← and →, by a larger step with Shift', () => {
    expect(sizeForKey('ArrowRight', false, sidebar)).toBe(240 + SPLITTER_STEP);
    expect(sizeForKey('ArrowLeft', false, sidebar)).toBe(240 - SPLITTER_STEP);
    expect(sizeForKey('ArrowRight', true, sidebar)).toBe(240 + SPLITTER_LARGE_STEP);
    expect(sizeForKey('ArrowUp', false, sidebar)).toBeUndefined();
  });

  it('moves a horizontal splitter with ↑ and ↓', () => {
    const bottom = { ...sidebar, orientation: 'horizontal' as const };
    expect(sizeForKey('ArrowDown', false, bottom)).toBe(240 + SPLITTER_STEP);
    expect(sizeForKey('ArrowUp', false, bottom)).toBe(240 - SPLITTER_STEP);
    expect(sizeForKey('ArrowLeft', false, bottom)).toBeUndefined();
  });

  it('grows a panel placed after the splitter when the line moves towards it', () => {
    const right = { ...sidebar, reversed: true };
    expect(sizeForKey('ArrowLeft', false, right)).toBe(240 + SPLITTER_STEP);
    expect(sizeForKey('ArrowRight', false, right)).toBe(240 - SPLITTER_STEP);
  });

  it('stays within its limits, and Home and End go to them', () => {
    expect(sizeForKey('ArrowLeft', true, { ...sidebar, size: 170 })).toBe(160);
    expect(sizeForKey('ArrowRight', true, { ...sidebar, size: 400 })).toBe(420);
    expect(sizeForKey('Home', false, sidebar)).toBe(160);
    expect(sizeForKey('End', false, sidebar)).toBe(420);
  });

  it('collapses with Enter and restores the last size with Enter again', () => {
    expect(sizeForKey('Enter', false, sidebar)).toBe(160);
    expect(sizeForKey('Enter', false, { ...sidebar, size: 160 })).toBe(300);
    expect(sizeForKey('Enter', false, { ...sidebar, size: 160, restoreTo: 999 })).toBe(420);
  });

  it('ignores other keys and rounds dragged sizes', () => {
    expect(sizeForKey('a', false, sidebar)).toBeUndefined();
    expect(clampSize(250.6, 160, 420)).toBe(251);
  });
});
