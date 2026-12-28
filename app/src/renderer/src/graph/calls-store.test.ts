import type { CallsAnswer } from '@shared/calls';
import { describe, expect, it } from 'vitest';
import { call, calls, fn, VAULT } from './calls-fixtures';
import { buildCalls, type CallsFilter } from './calls-model';
import { CallsStore } from './calls-store';

const result = calls(
  [fn('open'), fn('check'), fn('encrypt', { owner: 'Crypto' })],
  [call(0, 1), call(1, 2)],
);
const OPEN = `${VAULT}->open()V`;
const CHECK = `${VAULT}->check()V`;
const CRYPTO = 'class:out:La/Crypto;';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An engine that answers when told to, and a drawer that may fail. */
function setup(at: string | null = null) {
  const asked: { request: number; answer: (a?: CallsAnswer | Error | null) => void }[] = [];
  const cancelled: number[] = [];
  const drawn: { filter: CallsFilter; open: string[] }[] = [];
  const broken = { drawing: false };
  const store = new CallsStore(
    { id: VAULT, name: 'Vault' },
    at,
    {
      get: (request) =>
        new Promise((resolve, reject) => {
          asked.push({
            request,
            answer: (a = { graph: JSON.stringify(result) }) => {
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
    {
      draw: (graph, filter, open) => {
        drawn.push({ filter, open: [...open] });
        return broken.drawing
          ? Promise.reject(new Error('no drawing'))
          : Promise.resolve(buildCalls(JSON.parse(graph) as typeof result, filter, open));
      },
    },
  );
  return { store, asked, cancelled, drawn, broken };
}

async function done(at: string | null = null) {
  const made = setup(at);
  void made.store.load();
  made.asked[0]?.answer();
  await settle();
  return made;
}

describe('the store of a calls graph', () => {
  it('starts in the function asked from, to be brought into sight, or in the first', async () => {
    const at = await done(CHECK);
    expect(at.store.snapshot()).toMatchObject({ status: 'done', selected: CHECK, reveal: true });
    const none = await done();
    expect(none.store.snapshot()).toMatchObject({ selected: OPEN, reveal: false, transform: null });
  });

  it('unfolds and folds a class without asking again, and keeps its box where it was', async () => {
    const { store, asked, drawn } = await done();
    store.setView({ x: 10, y: 20, scale: 2 });
    store.select(CRYPTO);
    const place = () => {
      const { drawing, transform } = store.snapshot();
      const box = drawing?.boxes.find((b) => b.id === CRYPTO);
      return [(box?.x ?? 0) * 2 + (transform?.x ?? 0), (box?.y ?? 0) * 2 + (transform?.y ?? 0)];
    };
    const before = place();
    store.toggle(CRYPTO);
    await settle();
    expect(asked).toHaveLength(1);
    expect(drawn.at(-1)?.open).toEqual([CRYPTO]);
    expect(store.snapshot().selected).toBe(CRYPTO);
    expect(place()).toEqual(before);
    // From one of its functions, it folds, and the class takes the selection.
    const member = store.snapshot().drawing?.boxes.find((b) => b.group === CRYPTO)?.id ?? '';
    store.select(member);
    store.toggle(member);
    await settle();
    expect(drawn.at(-1)?.open).toEqual([]);
    expect(store.snapshot().selected).toBe(CRYPTO);
  });

  it('draws again for the toggles', async () => {
    const { store, asked, drawn } = await done();
    store.setFilter({ others: false });
    expect(store.snapshot().filter).toEqual({ others: false, libraries: true });
    await settle();
    expect(drawn.at(-1)?.filter).toEqual({ others: false, libraries: true });
    expect(store.snapshot().drawing?.hidden).toBe(1);
    expect(asked).toHaveLength(1);
  });

  it('tries again what failed, with the toggles as they are', async () => {
    const { store, asked, drawn, broken } = setup();
    void store.load();
    asked[0]?.answer(new Error('broke'));
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', drawing: null });
    expect(store.snapshot().error).toContain('broke');
    void store.retry();
    asked[1]?.answer();
    await settle();
    expect(store.snapshot().status).toBe('done');
    broken.drawing = true;
    store.setFilter({ libraries: false });
    await settle();
    expect(store.snapshot().status).toBe('failed');
    broken.drawing = false;
    void store.retry();
    await settle();
    expect(drawn.at(-1)?.filter.libraries).toBe(false);
    expect(store.snapshot().drawing?.filter.libraries).toBe(false);
    expect(asked).toHaveLength(2);
  });

  it('can be tried again when the project was opened again meanwhile', async () => {
    const { store, asked } = setup();
    void store.load();
    asked[0]?.answer(null);
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: null });
    // Asked for again from the code, it is.
    store.reveal(CHECK);
    asked[1]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'done', selected: CHECK, reveal: true });
  });

  it('selects the function asked for again, also while it is on its way', async () => {
    const { store, asked } = setup();
    void store.load();
    store.reveal(CHECK);
    asked[0]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ selected: CHECK, reveal: true });
    expect(asked).toHaveLength(1);
    store.revealed();
    store.reveal(null);
    expect(store.snapshot()).toMatchObject({ selected: CHECK, reveal: false });
    store.reveal(OPEN);
    expect(store.snapshot()).toMatchObject({ selected: OPEN, reveal: true });
  });

  it('cancels its request when closed, and drops the answer', async () => {
    const { store, asked, cancelled } = setup();
    void store.load();
    store.close();
    expect(cancelled).toEqual([asked[0]?.request]);
    asked[0]?.answer();
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', drawing: null });
  });

  const named = { graph: JSON.stringify(result).replaceAll('"check"', '"verify"') };
  const titles = (store: CallsStore) => store.snapshot().drawing?.boxes.map((b) => b.title.split('(')[0]);

  it('takes the new names with its classes open, its selection and its place (#163)', async () => {
    const { store, asked, drawn } = await done();
    store.toggle(CRYPTO);
    await settle();
    store.select(CHECK);
    store.setView({ x: 10, y: 20, scale: 2 });
    const place = () => {
      const { drawing, transform } = store.snapshot();
      const box = drawing?.boxes.find((b) => b.id === CHECK);
      return box && transform && [transform.x + box.x * 2, transform.y + box.y * 2];
    };
    const before = place();
    const boxes = store.snapshot().drawing?.boxes.map((b) => b.id);
    store.refresh();
    expect(asked).toHaveLength(1);
    store.renamed();
    store.refresh();
    expect(store.snapshot().drawing).not.toBeNull();
    asked[1]?.answer(named);
    await settle();
    expect(titles(store)).toContain('verify');
    expect(titles(store)).not.toContain('check');
    expect(store.snapshot()).toMatchObject({ status: 'done', selected: CHECK });
    expect(store.snapshot().drawing?.boxes.map((b) => b.id)).toEqual(boxes);
    expect(drawn.at(-1)?.open).toEqual([CRYPTO]);
    expect(place()).toEqual(before);
    store.refresh();
    expect(asked).toHaveLength(2);
  });

  it('asks again though an answer from before the rename came first (#163)', async () => {
    const { store, asked } = setup();
    void store.load();
    store.renamed();
    asked[0]?.answer();
    await settle();
    store.refresh();
    asked[1]?.answer(named);
    await settle();
    expect(titles(store)).toContain('verify');
  });
});
