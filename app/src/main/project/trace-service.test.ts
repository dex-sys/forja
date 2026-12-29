import type { ProjectState } from '@shared/project';
import { ErrorCodes, Methods } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import {
  parseTraceArgs,
  parseTraceExpandArgs,
  parseTracePlaceArgs,
  parseTraceStartArgs,
  TraceService,
} from './trace-service';

const project = { name: 'a.apk', sizeBytes: 1, sha256: 'x', classCount: 1, loadMillis: 1, jadxVersion: '1' };
const open: ProjectState = { kind: 'open', path: '/a.apk', project, roots: [], engine: 'ready', life: 0 };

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

  it('takes a trace, a node or none, and how many functions more', async () => {
    expect(parseTraceExpandArgs([1, 'La;->m()V', 25])).toEqual([1, 'La;->m()V', 25]);
    expect(parseTraceExpandArgs([1, undefined, 1500])).toEqual([1, undefined, 1500]);
    for (const bad of [[1, undefined], [1, undefined, 0], [1, undefined, 1501], [1, 3, 5], [-1, undefined, 5]]) {
      expect(() => parseTraceExpandArgs(bad)).toThrow();
    }
    const run = service(() => Promise.resolve({ trace: 1 }));
    await run.trace.expand(1, undefined, 100);
    await run.trace.expand(1, 'La;->m()V', 25);
    expect(run.calls).toStrictEqual([
      [Methods.traceExpand, { trace: 1, more: 100 }],
      [Methods.traceExpand, { trace: 1, nodeId: 'La;->m()V', more: 25 }],
    ]);
  });

  it('takes a trace number', () => {
    expect(parseTraceArgs([3])).toEqual([3]);
    for (const bad of [[], ['3'], [-1], [1, 2]]) expect(() => parseTraceArgs(bad)).toThrow();
  });

  it('takes a place, a parameter too, and nothing else of it', () => {
    expect(parseTracePlaceArgs([{ methodId: 'La;->m()V', offset: -2, more: 1 }])).toEqual([
      { methodId: 'La;->m()V', offset: -2 },
    ]);
    // A method with many types (#189).
    const long = { methodId: `La;->m(${'Lcom/a/Type;'.repeat(255 * 5)})V`, offset: 0 };
    expect(parseTracePlaceArgs([long])).toEqual([long]);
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
    await expect(trace.expand(1, undefined, 5)).resolves.toEqual({ failed: 'lost' });
  });

  it('gives the graph as text: the window does not take it object by object', async () => {
    const result = { trace: 4, nodes: [], edges: [], done: true, limit: 100 };
    const { trace } = service(() => Promise.resolve(result));
    const answer = await trace.more(4);
    expect(answer).toEqual({ trace: 4, done: true, graph: JSON.stringify(result) });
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
