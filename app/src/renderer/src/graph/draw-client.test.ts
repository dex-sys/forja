import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowRequest } from './draw.worker';

/** A worker that answers when the test says. */
class FakeWorker {
  static readonly all: FakeWorker[] = [];
  readonly asked: FlowRequest[] = [];
  ended = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: FlowRequest) {
    this.asked.push(message);
  }
  terminate() {
    this.ended = true;
  }
  answer(text: string) {
    this.onmessage?.({ data: { request: this.asked.at(-1)?.request, text: JSON.stringify(text) } });
  }
}

describe('the drawing worker', () => {
  beforeEach(() => {
    FakeWorker.all.length = 0;
    vi.stubGlobal('Worker', FakeWorker);
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const drawer = async () => (await import('./draw-client')).flowInWorker;
  const flows = (worker: FakeWorker | undefined) => worker?.asked.map((m) => m.flow);
  const never = new AbortController().signal;

  it('draws one at a time, in order, in one worker', async () => {
    const { draw } = await drawer();
    const [one, two] = [draw('one', never), draw('two', never)];
    const [worker] = FakeWorker.all;
    expect(flows(worker)).toEqual(['one']);
    worker?.answer('1');
    expect(await one).toBe('1');
    expect(flows(worker)).toEqual(['one', 'two']);
    worker?.answer('2');
    expect(await two).toBe('2');
    expect(FakeWorker.all).toHaveLength(1);
  });

  it('leaves a drawing nobody waits for, and goes on with the next (#197)', async () => {
    const { draw } = await drawer();
    const slow = new AbortController();
    const one = draw('slow', slow.signal);
    const two = draw('two', never);
    slow.abort();
    await expect(one).rejects.toThrow('cancelled');
    const [first, second] = FakeWorker.all;
    expect(first?.ended).toBe(true);
    expect(flows(second)).toEqual(['two']);
    second?.answer('2');
    expect(await two).toBe('2');
  });

  it('takes back one that has not begun without stopping the other', async () => {
    const { draw } = await drawer();
    const later = new AbortController();
    const one = draw('one', never);
    const two = draw('two', later.signal);
    later.abort();
    await expect(two).rejects.toThrow('cancelled');
    const [worker] = FakeWorker.all;
    expect(worker?.ended).toBe(false);
    worker?.answer('1');
    expect(await one).toBe('1');
    expect(flows(worker)).toEqual(['one']);
    later.abort(); // over: nothing
    await expect(draw('never', later.signal)).rejects.toThrow('cancelled');
    expect(flows(worker)).toEqual(['one']);
  });

  it('says that a drawing failed, and makes the next in another worker', async () => {
    const { draw } = await drawer();
    const [one, two] = [draw('one', never), draw('two', never)];
    FakeWorker.all[0]?.onerror?.();
    await expect(one).rejects.toThrow('could not be drawn');
    FakeWorker.all[1]?.answer('2');
    expect(await two).toBe('2');
  });

  it('goes on with the next if one cannot be handed over', async () => {
    const { draw } = await drawer();
    const one = draw('one', never);
    const post = vi.spyOn(FakeWorker.prototype, 'postMessage').mockImplementationOnce(() => {
      throw new Error('too big');
    });
    const [two, three] = [draw('two', never), draw('three', never)];
    const refused = expect(two).rejects.toThrow('too big');
    const [worker] = FakeWorker.all;
    worker?.answer('1');
    expect(await one).toBe('1');
    await refused;
    post.mockRestore();
    worker?.answer('3');
    expect(await three).toBe('3');
  });
});
