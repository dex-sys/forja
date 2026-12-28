import type { CallsAnswer } from '@shared/calls';
import type { CallNode, CallsWayName, MethodCallsResult } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { call, fn } from './calls-fixtures';
import { buildEgo } from './ego-model';
import { EgoStore } from './ego-store';

const node = (name: string, callers = 1, callees = 1) => fn(name, { callers, callees });
const id = (name: string) => `La/Vault;->${name}()V`;
const START = id('open');

const answer = (
  nodes: readonly CallNode[],
  edges = [] as MethodCallsResult['edges'],
  more: Partial<MethodCallsResult> = {},
): CallsAnswer => ({
  graph: JSON.stringify({ nodes, edges, left: 0, partial: false, ...more }),
});

const start = answer([node('open', 2, 1)]);
const callees = answer([node('open', 2, 1), node('check')], [call(0, 1)]);
const callers = answer(
  [node('open', 2, 1), node('check'), node('run', 0, 1), node('press', 0, 1)],
  [call(0, 1), call(2, 0), call(3, 0)],
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An engine that answers when told to, and a drawer that may fail. */
function setup() {
  const asked: {
    request: number;
    shown: readonly string[];
    open: string | null;
    way: CallsWayName | null;
    more: number;
    answer: (a: CallsAnswer | Error | null) => Promise<void>;
  }[] = [];
  const cancelled: number[] = [];
  const broken = { drawing: false };
  const store = new EgoStore(
    { id: START, name: 'open' },
    {
      around: (request, shown, open, way, more) =>
        new Promise((resolve, reject) => {
          asked.push({
            request,
            shown,
            open,
            way,
            more,
            answer: async (a) => {
              if (a instanceof Error) reject(a);
              else resolve(a);
              await settle();
            },
          });
        }),
      cancel: (request) => {
        cancelled.push(request);
        return Promise.resolve();
      },
    },
    {
      draw: (input) =>
        broken.drawing
          ? Promise.reject(new Error('no drawing'))
          : Promise.resolve(buildEgo(input)),
    },
  );
  const last = () => {
    const found = asked.at(-1);
    if (!found) throw new Error('nothing asked');
    return found;
  };
  const shown = () => store.snapshot().drawing?.boxes.map((b) => b.id.slice(11, -3)) ?? [];
  return { store, asked, cancelled, broken, last, shown };
}

async function done() {
  const made = setup();
  void made.store.load();
  await made.last().answer(start);
  return made;
}

describe('a call graph opened by hand', () => {
  it('starts with the function alone: nothing opens by itself', async () => {
    const { store, asked, shown } = await done();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ shown: [START], open: null, way: null, more: 0 });
    expect(shown()).toEqual(['open']);
    expect(store.snapshot()).toMatchObject({ status: 'done', selected: START, canUndo: false });
  });

  it('puts what it calls after the box and who calls it before', async () => {
    const { store, last, shown } = await done();
    store.open(START, 'callees');
    expect(last()).toMatchObject({ open: START, way: 'callees', more: 25 });
    await last().answer(callees);
    store.open(START, 'callers');
    await last().answer(callers);
    expect(shown()).toEqual(['open', 'check', 'run', 'press']);
    const [open, check, run] = store.snapshot().drawing?.boxes ?? [];
    expect(check?.x).toBeGreaterThan(open?.x ?? Infinity);
    expect(run?.x).toBeLessThan(open?.x ?? -Infinity);
    expect(open?.sides).toEqual({
      callers: { total: 2, left: 0 },
      callees: { total: 1, left: 0 },
    });
  });

  it('keeps the box that was opened where it is on screen', async () => {
    const { store, last } = await done();
    const before = store.snapshot().drawing?.boxes[0];
    store.setView({ x: 100, y: 50, scale: 0.5 });
    store.open(START, 'callees');
    await last().answer(callees);
    store.open(START, 'callers');
    await last().answer(callers);
    const after = store.snapshot().drawing?.boxes[0];
    const view = store.snapshot().transform;
    expect((view?.x ?? 0) + (after?.x ?? 0) * 0.5).toBeCloseTo(100 + (before?.x ?? 0) * 0.5);
    expect((view?.y ?? 0) + (after?.y ?? 0) * 0.5).toBeCloseTo(50 + (before?.y ?? 0) * 0.5);
  });

  it('opens one after another, and each only once', async () => {
    const { store, asked, last } = await done();
    store.open(START, 'callees');
    store.open(START, 'callees');
    store.open(START, 'callers');
    expect(asked).toHaveLength(2);
    await last().answer(callees);
    expect(asked).toHaveLength(3);
    expect(last()).toMatchObject({ open: START, way: 'callers', shown: [START, id('check')] });
  });

  it('takes away only the box asked for, never the start, and brings it back', async () => {
    const { store, last, shown } = await done();
    store.open(START, 'callees');
    await last().answer(callees);
    store.open(START, 'callers');
    await last().answer(callers);
    store.remove(START);
    await settle();
    expect(shown()).toHaveLength(4);
    store.select(id('run'));
    store.remove(id('run'));
    await settle();
    expect(shown()).toEqual(['open', 'check', 'press']);
    expect(store.snapshot()).toMatchObject({ selected: START, canUndo: true, canRedo: false });
    expect(store.snapshot().drawing?.boxes[0]?.sides?.callers).toEqual({ total: 2, left: 1 });
    store.undo();
    await settle();
    expect(shown()).toEqual(['open', 'check', 'run', 'press']);
    expect(store.snapshot()).toMatchObject({ selected: id('run'), reveal: true, canRedo: true });
    store.redo();
    await settle();
    expect(shown()).toEqual(['open', 'check', 'press']);
    store.undo();
    await settle();
    store.undo();
    await settle();
    store.undo();
    await settle();
    expect(shown()).toEqual(['open']);
    expect(store.snapshot().canUndo).toBe(false);
  });

  it('gives the drawing and its selection at once, so that the focus follows both', async () => {
    const { store, last } = await done();
    store.open(START, 'callees');
    await last().answer(callees);
    store.open(START, 'callers');
    await last().answer(callers);
    // It stays after the undo: only the selection goes elsewhere.
    store.select(id('check'));
    const before = store.snapshot().drawing;
    const selected: (string | null)[] = [];
    store.subscribe(() => {
      if (store.snapshot().drawing !== before) selected.push(store.snapshot().selected);
    });
    store.undo();
    await settle();
    // Back to the box that was opened, never the new drawing with the old selection.
    expect(selected[0]).toBe(START);
  });

  it('drops the answer to what was asked before boxes went', async () => {
    const { store, last, cancelled, shown } = await done();
    store.open(START, 'callees');
    await last().answer(callees);
    store.open(START, 'callers');
    const late = last();
    store.remove(id('check'));
    expect(cancelled).toEqual([late.request]);
    await late.answer(callers);
    expect(shown()).toEqual(['open']);
    expect(store.snapshot().status).toBe('done');
  });

  it('asks again for what failed, with "Try again"', async () => {
    const { store, last, shown } = await done();
    store.open(START, 'callees');
    await last().answer(new Error('why'));
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: 'why' });
    void store.retry();
    expect(last()).toMatchObject({ open: START, way: 'callees' });
    await last().answer(callees);
    expect(shown()).toEqual(['open', 'check']);
    expect(store.snapshot().status).toBe('done');
  });

  it('can be retried when the engine had another project by then', async () => {
    const { store, last, shown } = setup();
    void store.load();
    await last().answer(null);
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: null });
    void store.retry();
    await last().answer(start);
    expect(shown()).toEqual(['open']);
  });

  it('draws again when the drawing was what failed', async () => {
    const { store, last, broken, shown } = await done();
    broken.drawing = true;
    store.open(START, 'callees');
    await last().answer(callees);
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: 'no drawing' });
    broken.drawing = false;
    await store.retry();
    expect(shown()).toEqual(['open', 'check']);
    expect(store.snapshot().status).toBe('done');
  });

  it('asks again for the counts not known yet, and puts an opening first', async () => {
    const { store, asked, last, cancelled } = setup();
    void store.load();
    await last().answer(answer([node('open', -1, 1)]));
    expect(asked).toHaveLength(2);
    expect(last()).toMatchObject({ open: null, more: 0 });
    expect(store.snapshot().status).toBe('done');
    const counting = last();
    store.open(START, 'callees');
    expect(cancelled).toEqual([counting.request]);
    expect(last()).toMatchObject({ way: 'callees' });
    await counting.answer(answer([node('open', 9, 9)]));
    await last().answer(answer([node('open', -1, 1), node('check')], [call(0, 1)]));
    expect(store.snapshot().drawing?.boxes[0]?.sides?.callers.total).toBe(-1);
    await last().answer(answer([node('open', 2, 1), node('check')], [call(0, 1)]));
    expect(store.snapshot().drawing?.boxes[0]?.sides?.callers.total).toBe(2);
    expect(asked).toHaveLength(4);
  });

  it('comes into sight when the same function is asked for again, and tries again', async () => {
    const { store, last } = await done();
    store.open(START, 'callees');
    await last().answer(callees);
    store.select(id('check'));
    store.reveal();
    expect(store.snapshot()).toMatchObject({ selected: START, reveal: true });
    store.open(id('check'), 'callees');
    await last().answer(new Error('why'));
    const failed = last();
    store.reveal();
    expect(last()).not.toBe(failed);
  });

  it('says when not all callers could be read', async () => {
    const { store, last } = await done();
    store.open(START, 'callees');
    await last().answer(answer([node('open', 2, 1), node('check')], [], { partial: true }));
    expect(store.snapshot().limit).toBe('partial');
  });

  it('goes on counting when it is brought back after its tab was closed', async () => {
    const { store, asked, last } = setup();
    void store.load();
    await last().answer(answer([node('open', -1, 1)]));
    store.close();
    expect(asked).toHaveLength(2);
    void store.load();
    expect(asked).toHaveLength(3);
    await last().answer(answer([node('open', 2, 1)]));
    expect(store.snapshot().drawing?.boxes[0]?.sides?.callers.total).toBe(2);
  });

  it('cancels what is on its way when its tab goes, and says it was not finished', () => {
    const { store, last, cancelled } = setup();
    void store.load();
    store.close();
    expect(cancelled).toEqual([last().request]);
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: null });
  });

  describe('after a rename (#163)', () => {
    const verify = { ...node('check'), name: 'verify' };
    const names = (store: EgoStore) => store.snapshot().drawing?.boxes.map((b) => b.title.split('(')[0]);

    it('asks for the names of its boxes, and keeps them, the selection and the zoom', async () => {
      const { store, asked, last, shown } = await done();
      store.open(START, 'callees');
      await last().answer(callees);
      store.select(id('check'));
      store.setView({ x: 5, y: 6, scale: 2 });
      const count = asked.length;
      store.renamed();
      store.refresh();
      expect(asked).toHaveLength(count + 1);
      expect(last()).toMatchObject({ shown: [START, id('check')], open: null });
      await last().answer(answer([node('open', 2, 1), verify], [call(0, 1)]));
      expect(names(store)).toEqual(['open', 'verify']);
      expect(shown()).toEqual(['open', 'check']);
      expect(store.snapshot()).toMatchObject({
        status: 'done',
        selected: id('check'),
        canUndo: true,
        transform: { scale: 2 },
      });
      expect(asked).toHaveLength(count + 1);
    });

    it('a box taken away before comes back with its new name', async () => {
      const { store, last } = await done();
      store.open(START, 'callees');
      await last().answer(callees);
      store.remove(id('check'));
      await settle();
      store.renamed();
      store.refresh();
      await last().answer(start);
      store.undo();
      await settle();
      await last().answer(answer([node('open', 2, 1), verify], [call(0, 1)]));
      expect(names(store)).toEqual(['open', 'verify']);
    });

    it('what was being opened is opened, though the one cancelled fails', async () => {
      const { store, asked, cancelled, last } = await done();
      store.open(START, 'callees');
      const old = last();
      store.renamed();
      expect(cancelled).toEqual([old.request]);
      store.refresh();
      expect(last()).toMatchObject({ open: START, way: 'callees' });
      expect(last()).not.toBe(old);
      await old.answer(new Error('Cancelled'));
      expect(store.snapshot().status).toBe('loading');
      await last().answer(answer([node('open', 2, 1), verify], [call(0, 1)]));
      expect(names(store)).toEqual(['open', 'verify']);
      expect(store.snapshot().status).toBe('done');
      expect(asked).toHaveLength(3);
    });

    it('does not ask without end for one the answer leaves out', async () => {
      const { store, asked, last } = await done();
      store.open(START, 'callees');
      await last().answer(callees);
      store.renamed();
      store.refresh();
      const count = asked.length;
      await last().answer(start);
      expect(asked).toHaveLength(count);
      expect(store.snapshot().status).toBe('done');
    });
  });
});
