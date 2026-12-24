import type { ProjectState } from '@shared/project';
import { Methods } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { CallsService, parseCallsArgs, parseCallsCancelArgs } from './calls-service';

const project = { name: 'a.apk', sizeBytes: 1, sha256: 'x', classCount: 1, loadMillis: 1, jadxVersion: '1' };
const open: ProjectState = { kind: 'open', path: '/a.apk', project, roots: [] };

function service(answer: (signal: AbortSignal | undefined) => Promise<unknown>) {
  const sent: [string, unknown][] = [];
  const signals: (AbortSignal | undefined)[] = [];
  let state: ProjectState = open;
  const service_ = new CallsService({
    engine: {
      request: <R>(method: string, params?: object, signal?: AbortSignal) => {
        sent.push([method, params]);
        signals.push(signal);
        return answer(signal) as Promise<R>;
      },
    },
    state: () => state,
  });
  return {
    calls: service_,
    sent,
    signals,
    closeProject: () => {
      state = { kind: 'none' };
    },
  };
}

describe('the arguments of the calls of a class', () => {
  it('takes a request number and a class', () => {
    expect(parseCallsArgs([1, 'La;'])).toEqual([1, 'La;']);
    for (const bad of [[1], [-1, 'La;'], [1.5, 'La;'], [1, ''], [1, 'a\0b'], [1, 'x'.repeat(100_000)], [1, 'La;', 2]]) {
      expect(() => parseCallsArgs(bad)).toThrow();
    }
    expect(parseCallsCancelArgs([3])).toEqual([3]);
    for (const bad of [[], ['1'], [1, 2]]) expect(() => parseCallsCancelArgs(bad)).toThrow();
  });
});

describe('asking for the calls of a class', () => {
  it('sends class/calls and gives the graph as text', async () => {
    const run = service(() => Promise.resolve({ left: 0 }));
    await expect(run.calls.get(1, 'La;')).resolves.toEqual({ graph: '{"left":0}' });
    expect(run.sent).toEqual([[Methods.classCalls, { classId: 'La;' }]]);
  });

  it('throws what fails', async () => {
    const run = service(() => Promise.reject(new Error('why')));
    await expect(run.calls.get(1, 'La;')).rejects.toThrow('why');
  });

  it('cancels in the engine, and answers null', async () => {
    const run = service(
      (signal) =>
        new Promise((_, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new Error('cancelled'));
          });
        }),
    );
    const answer = run.calls.get(7, 'La;');
    run.calls.cancel(8);
    expect(run.signals[0]?.aborted).toBe(false);
    run.calls.cancel(7);
    expect(run.signals[0]?.aborted).toBe(true);
    await expect(answer).resolves.toBeNull();
  });

  it('answers null for a project that is gone, and needs one', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const run = service(() => new Promise((resolve) => (finish = resolve)));
    const answer = run.calls.get(1, 'La;');
    run.closeProject();
    finish({ left: 0 });
    await expect(answer).resolves.toBeNull();
    await expect(run.calls.get(2, 'La;')).rejects.toThrow('No APK is open.');
  });
});
