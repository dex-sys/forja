import type { FlowAnswer, FlowView } from '@shared/flow';
import type { MethodCfgResult } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { block, flowResult, way } from './flow-fixtures';
import { buildFlow } from './flow-model';
import { boxAt, FlowStore, type FlowSpot } from './flow-store';

const METHOD = { id: 'La;->m()V', name: 'm' };

/** The same blocks in either view, placed differently: smali has a line more in the first. */
const graph = (view: FlowView): MethodCfgResult => {
  const blocks = [
    block(0, view === 'java' ? ['if (a) {'] : ['const/4 v0, 0', 'if-eqz p0, :a']),
    block(4, ['yes();']),
    block(8, ['no();']),
  ];
  const own = blocks.map((b) => ({ ...b, lines: b.lines.map((l) => ({ ...l, view })) }));
  return flowResult(own, [way(0, 1), way(0, 2)], view);
};

/** An engine that answers when told to. */
function setup(at: FlowSpot | null = null) {
  const asked: { request: number; view: FlowView; answer: (a?: FlowAnswer | Error | null) => void }[] = [];
  const cancelled: number[] = [];
  const store = new FlowStore(
    METHOD,
    at,
    {
      get: (request, _methodId, view) =>
        new Promise((resolve, reject) => {
          asked.push({
            request,
            view,
            answer: (a = { graph: JSON.stringify(graph(view)) }) => {
              if (a instanceof Error) reject(a);
              else resolve(a);
            },
          });
        }),
      cancel: (request) => {
        cancelled.push(request);
        return Promise.resolve();
      },
    },
    { draw: (text) => Promise.resolve(buildFlow(JSON.parse(text) as MethodCfgResult)) },
  );
  return { store, asked, cancelled };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const selectedBox = (store: FlowStore) => {
  const { drawing, selected } = store.snapshot();
  return drawing?.boxes.find((b) => b.id === selected);
};

describe('the store of a flow graph', () => {
  it('selects the block of the caret, else the start', async () => {
    const at = setup({ view: 'java', pos: 400 });
    void at.store.load();
    at.asked[0]?.answer();
    await settle();
    expect(at.store.snapshot()).toMatchObject({ status: 'done', selected: '4', view: 'java', reveal: true });

    // A method called there, not the one around: from its start, in the same view.
    const none = setup({ view: 'smali', pos: null });
    void none.store.load();
    expect(none.asked[0]?.view).toBe('smali');
    none.asked[0]?.answer();
    await settle();
    expect(none.store.snapshot()).toMatchObject({ selected: '0', reveal: false });
  });

  it('finds a block by any character of its line, not by another view’s', () => {
    const drawing = buildFlow(graph('java'));
    expect(boxAt(drawing, { view: 'java', pos: 406 })?.id).toBe('4');
    // A brace after it: no box has it.
    expect(boxAt(drawing, { view: 'java', pos: 407 })?.id).toBe('4');
    // Past the last line shown: a long block is cut, and the rest of it is there.
    expect(boxAt(drawing, { view: 'java', pos: 9_000 })?.id).toBe('8');
    expect(boxAt(drawing, { view: 'java', pos: null })).toBeNull();
    expect(boxAt(drawing, { view: 'smali', pos: 400 })).toBeNull();
  });

  it('keeps the block selected, and where it was on screen, in the other view', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer();
    await settle();
    store.select('8');
    store.setView({ x: 100, y: 50, scale: 2 });
    const before = selectedBox(store);
    void store.show('smali');
    // The old drawing stays while the other comes.
    expect(store.snapshot()).toMatchObject({ status: 'loading', view: 'smali' });
    expect(store.snapshot().drawing?.view).toBe('java');
    asked[1]?.answer();
    await settle();
    const after = selectedBox(store);
    expect(after?.id).toBe('8');
    expect(store.snapshot().drawing?.view).toBe('smali');
    const view = store.snapshot().transform;
    expect(after?.y).not.toBe(before?.y);
    expect((view?.y ?? 0) + (after?.y ?? 0) * 2).toBe(50 + (before?.y ?? 0) * 2);
    expect((view?.x ?? 0) + (after?.x ?? 0) * 2).toBe(100 + (before?.x ?? 0) * 2);
  });

  it('voids an older request when a newer one is made', async () => {
    const { store, asked, cancelled } = setup();
    void store.load();
    void store.show('smali');
    expect(cancelled).toEqual([asked[0]?.request]);
    expect(asked[1]?.request).not.toBe(asked[0]?.request);
    asked[1]?.answer();
    await settle();
    // Late.
    asked[0]?.answer();
    await settle();
    expect(store.snapshot().drawing?.view).toBe('smali');
    expect(store.snapshot().view).toBe('smali');
  });

  it('keeps the old drawing and its view if the other fails, and tries again', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer();
    await settle();
    void store.show('smali');
    asked[1]?.answer(new Error('Error invoking remote method: Error: broke'));
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', view: 'java' });
    expect(store.snapshot().error).toContain('broke');
    expect(store.snapshot().drawing?.view).toBe('java');
    void store.retry();
    expect(asked[2]?.view).toBe('smali');
    asked[2]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'done', view: 'smali' });
    expect(store.snapshot().drawing?.view).toBe('smali');
  });

  it('can be tried again when the project was opened again meanwhile', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer(null);
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: null });
    // Asked for again from the code, it is.
    store.reveal({ view: 'java', pos: 400 });
    asked[1]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'done', selected: '4' });
  });

  it('says a method has no code', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer({ failed: 'noCode', reason: 'It has no code.' });
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'noCode', drawing: null });
  });

  it('selects the caret’s block when asked for again, in its view', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer();
    await settle();
    store.reveal({ view: 'java', pos: 800 });
    expect(store.snapshot()).toMatchObject({ selected: '8', reveal: true });
    store.revealed();
    expect(store.snapshot().reveal).toBe(false);
    // Asked from a call to it: the block chosen stays.
    store.reveal({ view: 'java', pos: null });
    expect(store.snapshot()).toMatchObject({ selected: '8', reveal: false });
    store.reveal({ view: 'smali', pos: 400 });
    asked[1]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ selected: '4', view: 'smali', reveal: true });
  });

  it('cancels when closed, and ignores what comes later', async () => {
    const { store, asked, cancelled } = setup();
    void store.load();
    store.close();
    expect(cancelled).toEqual([asked[0]?.request]);
    asked[0]?.answer();
    await settle();
    expect(store.snapshot().drawing).toBeNull();
    expect(store.snapshot().status).not.toBe('loading');
  });

  it('asks again in the view on screen, though the other failed before (#163)', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer();
    await settle();
    void store.show('smali');
    asked[1]?.answer(new Error('no smali'));
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', view: 'java' });
    store.renamed(new Set(['Lb;']), true);
    store.refresh();
    expect(asked).toHaveLength(2);
    store.select('8');
    store.renamed(new Set(['Lb;']), false);
    store.refresh();
    expect(asked[2]?.view).toBe('java');
    asked[2]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'done', view: 'java', selected: '8' });
  });

  it('does not look for the caret in a code that has changed meanwhile (#163)', async () => {
    const { store, asked } = setup({ view: 'java', pos: 400 });
    void store.load();
    store.renamed(new Set(['La;']), false);
    store.refresh();
    asked[1]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'done', view: 'java', reveal: false });
  });

  it('stops the drawing being made when its tab closes, or another view is asked for (#197)', async () => {
    const signals: AbortSignal[] = [];
    const store = new FlowStore(
      METHOD,
      null,
      {
        get: (_request, _id, view) => Promise.resolve({ graph: JSON.stringify(graph(view)) }),
        cancel: () => Promise.resolve(),
      },
      {
        draw: (_text, signal) => {
          signals.push(signal);
          return new Promise(() => undefined);
        },
      },
    );
    void store.load();
    await settle();
    void store.show('smali');
    await settle();
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    store.close();
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: null });
  });
});
