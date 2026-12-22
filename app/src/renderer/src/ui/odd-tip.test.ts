import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideTip, scheduleTip, scrolledTip, TIP_DELAY_MS, tipStore } from './odd-tip';

const tip = { points: [0x410], anchor: { left: 1, top: 2, bottom: 3 } };
const wait = () => vi.advanceTimersByTime(TIP_DELAY_MS);

describe('the odd characters tip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    hideTip();
    vi.useRealTimers();
  });

  it('shows after the delay and goes when hidden', () => {
    scheduleTip('pointer', 'a', () => tip);
    expect(tipStore.current()).toBeNull();
    wait();
    expect(tipStore.current()).toBe(tip);
    hideTip();
    expect(tipStore.current()).toBeNull();
  });

  it('is hidden by its own source only', () => {
    scheduleTip('focus', 'a', () => tip);
    hideTip('pointer');
    wait();
    expect(tipStore.current()).toBe(tip);
  });

  it('does not restart over the same subject', () => {
    const find = vi.fn(() => tip);
    scheduleTip('pointer', 'a', find);
    vi.advanceTimersByTime(TIP_DELAY_MS - 1);
    scheduleTip('pointer', 'a', find);
    vi.advanceTimersByTime(1);
    expect(find).toHaveBeenCalledOnce();
  });

  it('keeps a pending keyboard tip through a scroll, not a pointer one', () => {
    scheduleTip('focus', 'a', () => tip);
    scrolledTip();
    wait();
    expect(tipStore.current()).toBe(tip);
    scrolledTip();
    expect(tipStore.current()).toBeNull();
    scheduleTip('pointer', 'b', () => tip);
    scrolledTip();
    wait();
    expect(tipStore.current()).toBeNull();
  });
});
