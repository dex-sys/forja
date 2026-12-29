import type { ProjectState } from '@shared/project';
import { ErrorCodes, Methods } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import {
  NotesService,
  parseAnchorArgs,
  parseDescribeArgs,
  parseNotesCancelArgs,
  parsePlacesArgs,
} from './notes-service';

const project = { name: 'a.apk', sizeBytes: 1, sha256: 'x', classCount: 1, loadMillis: 1, jadxVersion: '1' };
const open: ProjectState = { kind: 'open', path: '/a.apk', project, roots: [], engine: 'ready', life: 0 };

function service(answer: (signal: AbortSignal | undefined) => Promise<unknown>) {
  const calls: [string, unknown][] = [];
  let state: ProjectState = open;
  const notes = new NotesService({
    engine: {
      request: <R>(method: string, params?: object, signal?: AbortSignal) => {
        calls.push([method, params]);
        return answer(signal) as Promise<R>;
      },
    },
    state: () => state,
  });
  return {
    notes,
    calls,
    closeProject: () => {
      state = { kind: 'none' };
    },
  };
}

describe('the arguments about notes', () => {
  it('takes what each request needs and nothing else', () => {
    expect(parseAnchorArgs([1, 'La;', 'java', 0])).toEqual([1, 'La;', 'java', 0]);
    const anchor = { node: 'La;', offset: null };
    expect(parsePlacesArgs([1, 'La;', 'smali', [{ ...anchor, extra: 1 }]])).toEqual([
      1,
      'La;',
      'smali',
      [anchor],
    ]);
    expect(parseDescribeArgs([2, ['La;']])).toEqual([2, ['La;']]);
    // One of a long name has the rest with it (#189).
    const long = `L${'x'.repeat(5_000)};`;
    expect(parseDescribeArgs([2, ['La;', long]])).toEqual([2, ['La;', long]]);
    expect(parsePlacesArgs([1, long, 'java', [{ node: long, offset: null }]])[3]).toEqual([{ node: long, offset: null }]);
    expect(parseNotesCancelArgs([3])).toEqual([3]);
    for (const bad of [
      () => parseAnchorArgs([1, 'La;', 'xml', 0]),
      () => parseAnchorArgs([1, 'La;', 'java', -1]),
      () => parseAnchorArgs([1, '', 'java', 0]),
      () => parseAnchorArgs([1, 'La;', 'java']),
      () => parsePlacesArgs([1, 'La;', 'java', [{ node: 'La;', offset: -1 }]]),
      () => parsePlacesArgs([1, 'La;', 'java', [{ node: 'La;' }]]),
      () => parsePlacesArgs([1, 'La;', 'java', [null]]),
      () => parsePlacesArgs([1, 'La;', 'java', Array(10_001).fill(anchor)]),
      () => parseDescribeArgs([1, ['a\0']]),
      () => parseDescribeArgs([1, 'La;']),
      () => parseNotesCancelArgs(['3']),
    ]) {
      expect(bad).toThrow();
    }
  });
});

describe('asking about notes', () => {
  it('asks the engine, and fills in what it leaves out when null', async () => {
    const run = service(() => Promise.resolve({ node: 'La;' }));
    await expect(run.notes.anchor(1, 'La;', 'java', 4)).resolves.toEqual({
      node: 'La;',
      offset: null,
    });
    expect(run.calls).toEqual([[Methods.noteAnchor, { classId: 'La;', view: 'java', position: 4 }]]);
    const places = service(() => Promise.resolve({ places: [null] }));
    await expect(places.notes.places(1, 'La;', 'java', [])).resolves.toEqual([null]);
    const names = service(() => Promise.resolve({ nodes: [{ id: 'La;' }, null] }));
    await expect(names.notes.describe(1, ['La;', 'Lb;'])).resolves.toEqual([
      { id: 'La;', params: null },
      null,
    ]);
  });

  it('answers null once cancelled, or when the project is not the same', async () => {
    let finish: (v: unknown) => void = () => undefined;
    const signals: (AbortSignal | undefined)[] = [];
    const run = service((signal) => {
      signals.push(signal);
      return new Promise((done) => {
        finish = done;
      });
    });
    const first = run.notes.describe(1, ['La;']);
    run.notes.cancel(1);
    expect(signals[0]?.aborted).toBe(true);
    finish({ nodes: [] });
    await expect(first).resolves.toBeNull();

    const second = run.notes.describe(2, ['La;']);
    run.closeProject();
    finish({ nodes: [] });
    await expect(second).resolves.toBeNull();
    await expect(run.notes.describe(3, ['La;'])).resolves.toBeNull();
  });

  it('passes on an error that is not a cancel', async () => {
    const fail = (code: number) => () => Promise.reject(Object.assign(new Error('why'), { code }));
    await expect(service(fail(ErrorCodes.InternalError)).notes.describe(1, [])).rejects.toThrow('why');
    await expect(service(fail(ErrorCodes.RequestCancelled)).notes.describe(1, [])).resolves.toBeNull();
  });
});
