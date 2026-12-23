import type { ProjectState } from '@shared/project';
import { ErrorCodes, Methods } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import {
  parseTraceArgs,
  parseTracePlaceArgs,
  parseTraceStartArgs,
  TraceService,
} from './trace-service';

const project = { name: 'a.apk', sizeBytes: 1, sha256: 'x', classCount: 1, loadMillis: 1, jadxVersion: '1' };
const open: ProjectState = { kind: 'open', path: '/a.apk', project, roots: [] };

function service(answer: () => Promise<unknown>) {
  const calls: [string, unknown][] = [];
  let state: ProjectState = open;
  const trace = new TraceService({
    engine: {
      request: <R>(method: string, params?: object) => {
        calls.push([method, params]);
        return answer() as Promise<R>;
      },
    },
    state: () => state,
  });
  return {
    trace,
    calls,
    closeProject: () => {
      state = { kind: 'none' };
    },
  };
}

const failWith = (code: number) => () => Promise.reject(Object.assign(new Error('no'), { code }));

describe('the arguments of a trace', () => {
  it('takes a class, a node and an offset', () => {
    expect(parseTraceStartArgs(['La;', 'local:1', 0])).toEqual(['La;', 'local:1', 0]);
    for (const bad of [['La;', 'n'], ['La;', 'n', -1], ['La;', 'n', 1.5], ['', 'n', 1], ['La;', 3, 1]]) {
      expect(() => parseTraceStartArgs(bad)).toThrow();
    }
  });

  it('takes a call with no node, and sends none', async () => {
    expect(parseTraceStartArgs(['La;', undefined, 7])).toEqual(['La;', undefined, 7]);
    const run = service(() => Promise.resolve({ trace: 1 }));
    await run.trace.start('La;', undefined, 7);
    expect(run.calls).toStrictEqual([[Methods.traceStart, { classId: 'La;', start: 7 }]]);
  });

  it('takes a trace number', () => {
    expect(parseTraceArgs([3])).toEqual([3]);
    for (const bad of [[], ['3'], [-1], [1, 2]]) expect(() => parseTraceArgs(bad)).toThrow();
  });

  it('takes a place, a parameter too, and nothing else of it', () => {
    expect(parseTracePlaceArgs([{ methodId: 'La;->m()V', offset: -2, more: 1 }])).toEqual([
      { methodId: 'La;->m()V', offset: -2 },
    ]);
    for (const bad of [[null], [{ methodId: '', offset: 0 }], [{ methodId: 'm', offset: 'a' }]]) {
      expect(() => parseTracePlaceArgs(bad)).toThrow();
    }
  });
});

describe('the trace service', () => {
  it('says as a value that the value was not found, or the trace is gone', async () => {
    const { trace } = service(failWith(ErrorCodes.TraceNotFound));
    await expect(trace.start('La;', 'n', 1)).resolves.toEqual({ failed: 'notFound' });
    await expect(trace.more(1)).resolves.toEqual({ failed: 'lost' });
  });

  it('passes any other failure on', async () => {
    const { trace } = service(failWith(ErrorCodes.InternalError));
    await expect(trace.more(1)).rejects.toThrow('no');
  });

  it('answers null once the project has gone', async () => {
    const run = service(() => Promise.resolve({ trace: 1 }));
    const asked = run.trace.start('La;', 'n', 1);
    run.closeProject();
    await expect(asked).resolves.toBeNull();
  });

  it('does not fail to close', async () => {
    const run = service(failWith(ErrorCodes.TraceNotFound));
    await expect(run.trace.close(4)).resolves.toBeUndefined();
    expect(run.calls).toEqual([[Methods.traceClose, { trace: 4 }]]);
  });
});
