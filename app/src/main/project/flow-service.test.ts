import { MAX_NODE_ID } from '@shared/tree';
import type { ProjectState } from '@shared/project';
import { ErrorCodes, Methods } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { FlowService, parseFlowArgs, parseFlowCancelArgs } from './flow-service';

const project = { name: 'a.apk', sizeBytes: 1, sha256: 'x', classCount: 1, loadMillis: 1, jadxVersion: '1' };
const open: ProjectState = { kind: 'open', path: '/a.apk', project, roots: [], engine: 'ready', life: 0 };

function service(answer: (signal: AbortSignal | undefined) => Promise<unknown>) {
  const calls: [string, unknown][] = [];
  const signals: (AbortSignal | undefined)[] = [];
  let state: ProjectState = open;
  const flow = new FlowService({
    engine: {
      request: <R>(method: string, params?: object, signal?: AbortSignal) => {
        calls.push([method, params]);
        signals.push(signal);
        return answer(signal) as Promise<R>;
      },
    },
    state: () => state,
  });
  return {
    flow,
    calls,
    signals,
    closeProject: () => {
      state = { kind: 'none' };
    },
  };
}

const failWith = (code: number) => () => Promise.reject(Object.assign(new Error('why'), { code }));

describe('the arguments of a flow graph', () => {
  it('takes a request number, a method and a view', () => {
    expect(parseFlowArgs([1, 'La;->m()V', 'smali'])).toEqual([1, 'La;->m()V', 'smali']);
    for (const bad of [
      [1, 'La;->m()V'],
      [1, 'La;->m()V', 'kotlin'],
      [-1, 'La;->m()V', 'java'],
      [1.5, 'La;->m()V', 'java'],
      [1, '', 'java'],
      [1, 'a\0b', 'java'],
      [1, 'x'.repeat(MAX_NODE_ID + 1), 'java'],
      [1, 'La;->m()V', 'java', 2],
    ]) {
      expect(() => parseFlowArgs(bad)).toThrow();
    }
    expect(parseFlowCancelArgs([3])).toEqual([3]);
    for (const bad of [[], ['1'], [1, 2]]) expect(() => parseFlowCancelArgs(bad)).toThrow();
  });
});

describe('asking for a flow graph', () => {
  it('sends method/cfg and gives the graph as text', async () => {
    const run = service(() => Promise.resolve({ left: 0 }));
    await expect(run.flow.get(1, 'La;->m()V', 'java')).resolves.toEqual({ graph: '{"left":0}' });
    expect(run.calls).toEqual([[Methods.methodCfg, { methodId: 'La;->m()V', view: 'java' }]]);
  });

  it('gives a method with no code as a value, and throws what else fails', async () => {
    await expect(service(failWith(ErrorCodes.NoCode)).flow.get(1, 'La;->m()V', 'java')).resolves.toEqual({
      failed: 'noCode',
      reason: 'why',
    });
    await expect(service(failWith(ErrorCodes.NodeNotFound)).flow.get(1, 'La;->m()V', 'java')).rejects.toThrow('why');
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
    const answer = run.flow.get(7, 'La;->m()V', 'java');
    run.flow.cancel(8);
    expect(run.signals[0]?.aborted).toBe(false);
    run.flow.cancel(7);
    expect(run.signals[0]?.aborted).toBe(true);
    await expect(answer).resolves.toBeNull();
  });

  it('answers null for a project that is gone, and needs one', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const run = service(() => new Promise((resolve) => (finish = resolve)));
    const answer = run.flow.get(1, 'La;->m()V', 'java');
    run.closeProject();
    finish({ left: 0 });
    await expect(answer).resolves.toBeNull();
    await expect(run.flow.get(2, 'La;->m()V', 'java')).rejects.toThrow('No APK is open.');
  });
});
