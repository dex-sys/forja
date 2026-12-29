import { describe, expect, it } from 'vitest';
import type { ProjectState } from '@shared/project';
import type { ProjectSummary, TreeFilterResult, TreeNode } from '@shared/protocol';
import { MAX_FILTER_QUERY, MAX_NODE_ID } from '@shared/tree';
import { parseFilterArgs, parseNodeIdArgs, TreeService } from './tree-service';

const summary = (name: string): ProjectSummary => ({
  name,
  sizeBytes: 1,
  sha256: name,
  classCount: 1,
  loadMillis: 1,
  jadxVersion: '1.5.6',
});
const openState = (project: ProjectSummary): Extract<ProjectState, { kind: 'open' }> => ({
  kind: 'open',
  path: `/apps/${project.name}`,
  project,
  roots: [],
  engine: 'ready',
  life: 0,
});
const NODE: TreeNode = { id: 'LA;', kind: 'class', name: 'A', hasChildren: false };
const RESULT: TreeFilterResult = { roots: [], matches: 0, truncated: false };

interface Call {
  method: string;
  params: unknown;
  signal: AbortSignal | undefined;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

function setup(initial: ProjectState = openState(summary('a.apk'))) {
  let state = initial;
  const calls: Call[] = [];
  const engine = {
    request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R> {
      return new Promise<R>((resolve, reject) => {
        calls.push({ method, params, signal, resolve: resolve as (v: unknown) => void, reject });
        signal?.addEventListener('abort', () => {
          reject(new Error('cancelled'));
        });
      });
    },
  };
  const service = new TreeService({ engine, state: () => state });
  return {
    service,
    calls,
    setState: (s: ProjectState) => {
      state = s;
    },
  };
}

describe('TreeService', () => {
  it('asks the engine for the children of a node', async () => {
    const { service, calls } = setup();
    const answer = service.children('pkg:com.a');
    expect(calls[0]).toMatchObject({ method: 'tree/children', params: { nodeId: 'pkg:com.a' } });
    calls[0]?.resolve({ children: [NODE] });
    await expect(answer).resolves.toEqual([NODE]);
  });

  it('answers null when another project opened meanwhile', async () => {
    const { service, calls, setState } = setup();
    const answer = service.children('pkg:com.a');
    setState(openState(summary('b.apk')));
    calls[0]?.resolve({ children: [NODE] });
    await expect(answer).resolves.toBeNull();
  });

  it('keeps answering while the same project only gains a notice', async () => {
    const first = openState(summary('a.apk'));
    const { service, calls, setState } = setup(first);
    const answer = service.children('pkg:com.a');
    setState({ ...first, failure: { name: 'x', reason: 'unreadable', message: 'no' } });
    calls[0]?.resolve({ children: [NODE] });
    await expect(answer).resolves.toEqual([NODE]);
  });

  it('refuses when no APK is open', async () => {
    const { service, calls } = setup({ kind: 'none' });
    await expect(service.children('pkg:com.a')).rejects.toThrow('No APK is open.');
    await expect(service.filter('a')).rejects.toThrow('No APK is open.');
    expect(calls).toHaveLength(0);
  });

  it('filters with the engine default limit', async () => {
    const { service, calls } = setup();
    const answer = service.filter('dog');
    expect(calls[0]).toMatchObject({ method: 'tree/filter', params: { query: 'dog', limit: null } });
    calls[0]?.resolve(RESULT);
    await expect(answer).resolves.toBe(RESULT);
  });

  it('cancels the previous filter, which answers null', async () => {
    const { service, calls } = setup();
    const first = service.filter('d');
    const second = service.filter('do');
    expect(calls[0]?.signal?.aborted).toBe(true);
    expect(calls[1]?.signal?.aborted).toBe(false);
    await expect(first).resolves.toBeNull();
    calls[1]?.resolve(RESULT);
    await expect(second).resolves.toBe(RESULT);
  });

  it('answers null to a filter the engine cancelled itself', async () => {
    const { service, calls } = setup();
    const answer = service.filter('d');
    calls[0]?.reject(Object.assign(new Error('cancelled'), { code: -32800 }));
    await expect(answer).resolves.toBeNull();
  });

  it('passes on the errors of the filter that is still current', async () => {
    const { service, calls } = setup();
    const answer = service.filter('d');
    calls[0]?.reject(new Error('The engine stopped.'));
    await expect(answer).rejects.toThrow('The engine stopped.');
  });

  it('answers null to a filter whose project closed meanwhile', async () => {
    const { service, calls, setState } = setup();
    const answer = service.filter('d');
    setState(openState(summary('b.apk')));
    calls[0]?.resolve(RESULT);
    await expect(answer).resolves.toBeNull();
  });
});

describe('tree IPC arguments', () => {
  it('take one node id', () => {
    expect(parseNodeIdArgs(['pkg:com.a'])).toEqual(['pkg:com.a']);
    // As an APK may name them (#189).
    const long = `L${'x'.repeat(65_535)};`;
    expect(parseNodeIdArgs([long])).toEqual([long]);
    for (const bad of [[], [''], ['a', 'b'], [1], ['a\0'], ['x'.repeat(MAX_NODE_ID + 1)]]) {
      expect(() => parseNodeIdArgs(bad)).toThrow();
    }
  });

  it('take one trimmed query within the engine limit', () => {
    expect(parseFilterArgs(['  Dog '])).toEqual(['Dog']);
    expect(parseFilterArgs(['x'.repeat(MAX_FILTER_QUERY)])).toHaveLength(1);
    for (const bad of [[], ['   '], [null], ['a', 'b'], ['x'.repeat(MAX_FILTER_QUERY + 1)]]) {
      expect(() => parseFilterArgs(bad)).toThrow();
    }
  });
});
