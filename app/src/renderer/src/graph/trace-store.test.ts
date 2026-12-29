import { ENGINE_STOPPED } from '@shared/project';
import type { TracePlaceResult, TraceResult } from '@shared/protocol';
import type { TraceAnswer } from '@shared/trace';
import { describe, expect, it, vi } from 'vitest';
import { drawer, edge, node, result, slice } from './fixtures';
import { TraceStore, type TraceApi } from './trace-store';

interface Call<R> {
  readonly resolve: (value: R) => void;
  readonly reject: (error: unknown) => void;
}

/** The trace calls, answered by hand. */
function fake(draw = drawer.draw, nodeId = 'n') {
  const asked: Call<TraceAnswer | null>[] = [];
  const places: Call<TracePlaceResult | null>[] = [];
  const closed: number[] = [];
  const calls: unknown[][] = [];
  const starts = { n: 0 };
  const answer = <R>(list: Call<R>[]) =>
    new Promise<R>((resolve, reject) => {
      list.push({ resolve, reject });
    });
  const api: TraceApi = {
    start: () => {
      starts.n++;
      return answer(asked);
    },
    more: (trace) => {
      calls.push(['more', trace]);
      return answer(asked);
    },
    expand: (trace, nodeId, more) => {
      calls.push(['expand', trace, nodeId, more]);
      return answer(asked);
    },
    close: (trace) => {
      closed.push(trace);
      return Promise.resolve();
    },
    place: () => answer(places),
  };
  const store = new TraceStore({ classId: 'La;', nodeId, start: 3 }, api, { ...drawer, draw });
  return { store, asked, places, closed, calls, starts };
}

const origin = node('o', { origin: true });
const first = result([origin], [], false);
const whole = result([origin, node('a')], [edge(0, 1)]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function reply(
  run: ReturnType<typeof fake>,
  i: number,
  answer: TraceResult | TraceAnswer | null,
) {
  run.asked[i]?.resolve(answer && 'nodes' in answer ? slice(answer) : answer);
  await settle();
}

const boxes = (store: TraceStore) => store.snapshot().drawing?.boxes.map((b) => b.node.name);

describe('the trace store', () => {
  it('goes on slice by slice and draws each', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, first);
    expect(run.store.snapshot().status).toBe('tracing');
    expect(boxes(run.store)).toEqual(['o']);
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

  it('keeps its drawing when the engine stops, and never uses its number again (S3-11)', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, first);
    run.asked[1]?.reject(new Error(ENGINE_STOPPED));
    await settle();
    run.store.engineLost();
    expect(run.store.snapshot().status).toBe('lost');
    expect(boxes(run.store)).toEqual(['o']);
    void run.store.expand(null, 100);
    run.store.close();
    // The next engine may have given number 1 to another trace.
    expect(run.closed).toEqual([]);
    expect(run.calls).toEqual([['more', 1]]);
  });

  it('a trace that found the engine stopped is made when it is back (S3-11)', async () => {
    const run = fake();
    void run.store.run();
    run.asked[0]?.reject(new Error(ENGINE_STOPPED));
    await settle();
    run.store.engineLost();
    run.store.engineBack();
    await reply(run, 1, whole);
    await reply(run, 1, whole);
    expect(run.store.snapshot().status).toBe('done');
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

  it('exports the newest graph with the filter on, and says how the trace ended', async () => {
    const about = {
      name: 'x',
      project: { name: 'a.apk', sha256: 'ab', jadxVersion: '1' },
      forjaVersion: '2',
      date: new Date(0),
    };
    const run = fake();
    void run.store.run();
    expect(await run.store.document(about)).toBeNull();
    await reply(run, 0, first);
    expect(await run.store.document(about)).toContain('Exported while still tracing');
    await reply(run, 1, whole);
    const all = await run.store.document(about);
    expect(all).toContain('The trace had finished.');
    expect(all).toContain('2. A.a');
    run.store.setFilter({ direction: 'from' });
    const from = await run.store.document(about);
    expect(from).toContain('Comes from');
    expect(from).not.toContain('2. A.a');
    // Its tab closed and came back: the drawing is still there to export.
    run.store.close();
    expect(await run.store.document(about)).toContain('The trace had finished.');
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

  it('stops the drawing of a tab that closes, and says it is not whole (#197)', async () => {
    const signals: AbortSignal[] = [];
    const run = fake((graph, filter, signal) => {
      signals.push(signal);
      if (signals.length > 1) return drawer.draw(graph, filter, signal);
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error('cancelled'));
        });
      });
    });
    void run.store.run();
    await reply(run, 0, whole);
    run.store.close();
    await settle();
    expect(signals.map((s) => s.aborted)).toEqual([true]);
    expect(run.store.snapshot()).toMatchObject({ status: 'stopped', error: null, drawing: null });
    // Traced again, it is drawn.
    void run.store.run();
    await reply(run, 1, whole);
    expect(run.store.snapshot().status).toBe('done');
    expect(boxes(run.store)).toHaveLength(2);
  });

  it('makes one drawing at a time, of the newest slice only, and always the last', async () => {
    const drawn: { count: number; end: () => Promise<void> }[] = [];
    const run = fake(
      (graph, filter) =>
        new Promise((resolve) => {
          drawn.push({
            count: (JSON.parse(graph) as TraceResult).nodes.length,
            end: async () => {
              resolve(await drawer.draw(graph, filter, new AbortController().signal));
              await settle();
            },
          });
        }),
    );
    const of = (n: number, done = false) =>
      result(
        Array.from({ length: n }, (_, i) => (i === 0 ? origin : node(`n${String(i)}`))),
        [],
        done,
      );
    void run.store.run();
    await reply(run, 0, of(1));
    // It asks for more without waiting for the drawing.
    await reply(run, 1, of(2));
    await reply(run, 2, of(3));
    await reply(run, 3, of(4, true));
    expect(drawn.map((l) => l.count)).toEqual([1]);
    await drawn[0]?.end();
    expect(boxes(run.store)).toHaveLength(1);
    expect(drawn.map((l) => l.count)).toEqual([1, 4]);
    await drawn[1]?.end();
    expect(boxes(run.store)).toHaveLength(4);
    expect(drawn).toHaveLength(2);
  });

  const two = result([origin, node('a')], [edge(0, 1)], false);
  const three = result([origin, node('a'), node('b')], [edge(0, 1), edge(0, 2)]);
  const at = (store: TraceStore, name: string) => {
    const { drawing, view } = store.snapshot();
    const box = drawing?.boxes.find((b) => b.node.name === name);
    if (!box || !view) return null;
    return { x: box.x * view.scale + view.x, y: box.y * view.scale + view.y };
  };

  it('fits a new slice again while the view is a fit', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, two);
    run.store.setView({ x: 5, y: 5, scale: 1 }, true);
    await reply(run, 1, three);
    expect(run.store.snapshot().view).toBeNull();
  });

  it('keeps the selected box, or the start, in its place once the user moved the view', async () => {
    for (const selected of ['a', null]) {
      const run = fake();
      void run.store.run();
      await reply(run, 0, two);
      if (selected) run.store.select(node(selected).id);
      run.store.setView({ x: 5, y: 7, scale: 0.5 });
      const before = at(run.store, selected ?? 'o');
      await reply(run, 1, three);
      expect(boxes(run.store)).toEqual(['o', 'a', 'b']);
      expect(at(run.store, selected ?? 'o')).toEqual(before);
      expect(run.store.snapshot().view?.scale).toBe(0.5);
    }
  });

  it('fits anew for a change of filter and for tracing again', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, whole);
    run.store.setView({ x: 5, y: 7, scale: 0.5 });
    void run.store.run();
    await reply(run, 1, three);
    expect(run.store.snapshot().view).toBeNull();
  });

  it('continues a stopped trace where it was, or from the start without one', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, first);
    run.store.stop();
    expect(run.store.snapshot()).toMatchObject({ status: 'stopped' });
    void run.store.resume();
    expect(run.store.snapshot()).toMatchObject({ status: 'tracing' });
    // The slice asked for before the stop is of no use any more.
    await reply(run, 1, three);
    expect(boxes(run.store)).toEqual(['o']);
    await reply(run, 2, whole);
    expect(run.store.snapshot().status).toBe('done');
    expect(boxes(run.store)).toEqual(['o', 'a']);
    expect(run.calls).toEqual([
      ['more', 1],
      ['more', 1],
    ]);

    const early = fake();
    void early.store.run();
    early.store.stop();
    void early.store.resume();
    await reply(early, 1, whole);
    expect(early.store.snapshot().status).toBe('done');
    expect(early.calls).toEqual([]);
  });

  it('expands one node or all, keeping the selection where it was', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, whole);
    run.store.select(node('a').id);
    run.store.setView({ x: 0, y: 0, scale: 1 }, true);
    const before = at(run.store, 'a');
    void run.store.expand(node('a').id, 25);
    expect(run.store.snapshot().status).toBe('tracing');
    // Not while it traces.
    void run.store.expand(null, 100);
    await reply(run, 1, three);
    expect(run.store.snapshot()).toMatchObject({ status: 'done', selected: node('a').id });
    expect(at(run.store, 'a')).toEqual(before);
    void run.store.expand(null, 100);
    run.store.stop();
    await reply(run, 2, two);
    expect(boxes(run.store)).toEqual(['o', 'a', 'b']);
    expect(run.calls).toEqual([
      ['expand', 1, node('a').id, 25],
      ['expand', 1, undefined, 100],
    ]);
  });

  it('says the trace is gone when an expansion finds it so, and no longer expands', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, whole);
    void run.store.expand(null, 100);
    await reply(run, 1, { failed: 'lost' });
    expect(run.store.snapshot()).toMatchObject({ status: 'lost' });
    expect(boxes(run.store)).toEqual(['o', 'a']);
    void run.store.expand(null, 100);
    expect(run.asked).toHaveLength(2);
  });

  it('does not expand a trace it closed', async () => {
    const run = fake();
    void run.store.run();
    await reply(run, 0, whole);
    run.store.close();
    void run.store.expand(null, 100);
    expect(run.asked).toHaveLength(1);
    expect(run.store.snapshot().status).toBe('lost');
  });

  it('keeps the find bar and its text', () => {
    const run = fake();
    run.store.setFind({ open: true });
    run.store.setFind({ text: 'x' });
    run.store.setFind({ open: false });
    expect(run.store.snapshot().find).toEqual({ open: false, text: 'x' });
  });

  describe('after a rename (#163)', () => {
    const HERE = new Set(['La;']);
    const renamed = result([origin, { ...node('a'), name: 'b' }], [edge(0, 1)]);
    const traced = async (nodeId = 'n') => {
      const run = fake(drawer.draw, nodeId);
      void run.store.run();
      await reply(run, 0, whole);
      return run;
    };

    it('says so, and draws the same trace with the new names', async () => {
      const run = await traced();
      expect(run.store.snapshot().oldNames).toBe(false);
      run.store.select(node('a').id);
      run.store.setView({ x: 1, y: 2, scale: 2 });
      run.store.renamed(HERE, false);
      expect(run.store.snapshot()).toMatchObject({ oldNames: true, redraw: 'names' });
      expect(boxes(run.store)).toEqual(['o', 'a']);
      void run.store.redraw();
      expect(run.calls).toEqual([['more', 1]]);
      await reply(run, 1, renamed);
      expect(boxes(run.store)).toEqual(['o', 'b']);
      expect(run.store.snapshot()).toMatchObject({
        status: 'done',
        oldNames: false,
        selected: node('a').id,
        view: { scale: 2 },
      });
      expect(run.starts.n).toBe(1);
    });

    it('an answer asked for before the rename does not have the new names', async () => {
      const run = fake(drawer.draw, 'La;->f:I');
      void run.store.run();
      run.store.renamed(HERE, false);
      await reply(run, 0, whole);
      expect(run.store.snapshot()).toMatchObject({ status: 'done', oldNames: true });
    });

    it('drops an answer that may be of what is now in that place', async () => {
      const run = fake();
      void run.store.run();
      run.store.renamed(HERE, false);
      await reply(run, 0, whole);
      expect(run.store.snapshot()).toMatchObject({ status: 'lost', redraw: null, drawing: null });
      expect(run.closed).toEqual([1]);
    });

    it('says nothing of a local variable: no box has its name', async () => {
      const run = await traced();
      run.store.renamed(HERE, true);
      expect(run.store.snapshot()).toMatchObject({ oldNames: false, redraw: 'names' });
      // The code it started in has changed all the same.
      run.store.close();
      expect(run.store.snapshot().redraw).toBeNull();
    });

    it('never traces again from a place of a code that is no more', async () => {
      const run = await traced();
      run.store.renamed(HERE, false);
      run.store.close();
      expect(run.store.snapshot().redraw).toBeNull();
      void run.store.redraw();
      void run.store.run();
      void run.store.resume();
      await settle();
      expect(run.starts.n).toBe(1);
      expect(run.store.snapshot().status).toBe('lost');
      expect(boxes(run.store)).toEqual(['o', 'a']);
    });

    it('nor when the engine is back', async () => {
      const run = fake();
      void run.store.run();
      run.asked[0]?.reject(new Error(ENGINE_STOPPED));
      await settle();
      run.store.renamed(HERE, false);
      run.store.engineLost();
      run.store.engineBack();
      expect(run.starts.n).toBe(1);
      expect(run.store.snapshot()).toMatchObject({ status: 'lost', redraw: null });
    });

    it('traces again a field, which is not found by its place', async () => {
      const run = await traced('La;->f:I');
      run.store.renamed(HERE, false);
      run.store.close();
      expect(run.store.snapshot().redraw).toBe('trace');
      void run.store.redraw();
      expect(run.starts.n).toBe(2);
      await reply(run, 1, renamed);
      expect(run.store.snapshot()).toMatchObject({ status: 'done', oldNames: false });
    });

    it('does not trust that its code is the same when another class is renamed', async () => {
      const run = await traced();
      run.store.renamed(new Set(['Lb;']), true);
      run.store.close();
      expect(run.store.snapshot().redraw).toBe('trace');
      // The engine names only the classes whose code it keeps.
      run.store.renamed(new Set(['Lb;']), false);
      expect(run.store.snapshot().redraw).toBeNull();
    });
  });
});
