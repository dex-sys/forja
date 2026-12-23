import type { TracePlaceResult } from '@shared/protocol';
import type { TraceAnswer } from '@shared/trace';
import { describe, expect, it, vi } from 'vitest';
import { edge, layout, node, result } from './fixtures';
import { TraceStore, type TraceApi } from './trace-store';

interface Call<R> {
  readonly resolve: (value: R) => void;
  readonly reject: (error: unknown) => void;
}

/** The trace calls, answered by hand. */
function fake() {
  const asked: Call<TraceAnswer | null>[] = [];
  const places: Call<TracePlaceResult | null>[] = [];
  const closed: number[] = [];
  const answer = <R>(list: Call<R>[]) =>
    new Promise<R>((resolve, reject) => {
      list.push({ resolve, reject });
    });
  const api: TraceApi = {
    start: () => answer(asked),
    more: () => answer(asked),
    close: (trace) => {
      closed.push(trace);
      return Promise.resolve();
    },
    place: () => answer(places),
  };
  const store = new TraceStore({ classId: 'La;', nodeId: 'n', start: 3 }, api, layout);
  return { store, asked, places, closed };
}

const origin = node('o', { origin: true });
const first = result([origin], [], false);
const whole = result([origin, node('a')], [edge(0, 1)]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function reply(run: ReturnType<typeof fake>, i: number, answer: TraceAnswer | null) {
  run.asked[i]?.resolve(answer);
  await settle();
}

const boxes = (store: TraceStore) => store.snapshot().drawing?.boxes.map((b) => b.node.name);

describe('the trace store', () => {
  it('goes on slice by slice and draws at the end', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, first);
    expect(run.store.snapshot()).toMatchObject({ status: 'tracing', drawing: null });
    await reply(run, 1, whole);
    expect(run.store.snapshot().status).toBe('done');
    expect(boxes(run.store)).toEqual(['o', 'a']);
    expect(run.asked).toHaveLength(2);
  });

  it('stops with what it has, and ignores the slice on its way', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, first);
    run.store.stop();
    await reply(run, 1, whole);
    expect(run.store.snapshot().status).toBe('stopped');
    expect(boxes(run.store)).toEqual(['o']);
    expect(run.asked).toHaveLength(2);
  });

  it('closes a trace that starts after its tab closed', async () => {
    const run = fake();
    void run.store.run();
    run.store.close();
    await reply(run, 0, first);
    expect(run.closed).toEqual([1]);
    expect(run.store.snapshot()).toMatchObject({ status: 'stopped', drawing: null });
  });

  it('closes its trace once, and keeps the drawing and its view', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, whole);
    run.store.select(origin.id);
    run.store.setView({ x: 1, y: 2, scale: 0.5 });
    run.store.close();
    run.store.close();
    expect(run.closed).toEqual([1]);
    expect(run.store.snapshot()).toMatchObject({
      status: 'done',
      selected: origin.id,
      view: { x: 1, y: 2, scale: 0.5 },
    });
    expect(boxes(run.store)).toEqual(['o', 'a']);
  });

  it('lays out again only for another graph or filter, fitting it anew', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, whole);
    const drawn = run.store.snapshot().drawing;
    run.store.setView({ x: 1, y: 1, scale: 1 });
    run.store.setFilter({ direction: 'both', possible: true });
    expect(run.store.snapshot().drawing).toBe(drawn);
    run.store.setFilter({ direction: 'from' });
    await settle();
    expect(boxes(run.store)).toEqual(['o']);
    expect(run.store.snapshot().view).toBeNull();
  });

  it('redraws with a toggle off, keeping the selection while its box stays', async () => {
    const run = fake();
    void run.store.run();
    const paths = result(
      [origin, node('a'), node('b')],
      [edge(0, 1), edge(0, 2, { certain: false })],
    );
    await reply(run, 0, paths);
    run.store.select(node('a').id);
    run.store.setFilter({ possible: false });
    await settle();
    expect(boxes(run.store)).toEqual(['o', 'a']);
    expect(run.store.snapshot()).toMatchObject({ selected: node('a').id, drawing: { hidden: 1 } });
    run.store.setFilter({ possible: true });
    await settle();
    run.store.select(node('b').id);
    run.store.setFilter({ possible: false });
    await settle();
    expect(run.store.snapshot().selected).toBeNull();
    // The other toggle and the direction stay as they were.
    expect(run.store.snapshot().filter).toEqual({
      direction: 'both',
      possible: false,
      libraries: true,
    });
  });

  it('keeps the graph when the engine has lost the trace, and traces again', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, first);
    await reply(run, 1, { failed: 'lost' });
    expect(run.store.snapshot().status).toBe('lost');
    expect(boxes(run.store)).toEqual(['o']);
    void run.store.run();
    expect(boxes(run.store)).toEqual(['o']);
    await reply(run, 2, whole);
    expect(boxes(run.store)).toEqual(['o', 'a']);
    expect(run.closed).toEqual([]);
  });

  it('says a value was not found, or why it failed', async () => {
    const missing = fake();
    void missing.store.run();
    await reply(missing, 0, { failed: 'notFound' });
    expect(missing.store.snapshot()).toMatchObject({ status: 'notFound', drawing: null });
    const broken = fake();
    void broken.store.run();
    broken.asked[0]?.reject(new Error('boom'));
    await settle();
    expect(broken.store.snapshot()).toMatchObject({ status: 'failed', error: 'boom' });
  });

  it('gives only the last place asked for', async () => {
    const run = fake();
    const placed = vi.fn();
    const point = { methodId: 'm', offset: 0 };
    const one = run.store.place(point).then(placed);
    const two = run.store.place(point).then(placed);
    const at: TracePlaceResult = {
      classId: 'La;',
      view: 'java',
      place: { start: 1, end: 2, line: 1, text: 'x', from: 0, to: 1 },
    };
    run.places[1]?.resolve(at);
    await two;
    run.places[0]?.resolve(at);
    await one;
    expect(placed.mock.calls).toEqual([[at], [null]]);
  });
});
