import { describe, expect, it } from 'vitest';
import type { ProjectState } from '@shared/project';
import type { ProjectSummary, SymbolSearchResult } from '@shared/protocol';
import { MAX_SYMBOL_QUERY } from '@shared/code';
import { parseSymbolArgs, SYMBOL_LIMIT, SymbolsService } from './symbols-service';

const summary = (name: string): ProjectSummary => ({
  name,
  sizeBytes: 1,
  sha256: name,
  classCount: 1,
  loadMillis: 1,
  jadxVersion: '1.5.6',
});
const openState = (project: ProjectSummary): ProjectState => ({
  kind: 'open',
  path: `/apps/${project.name}`,
  project,
  roots: [],
  engine: 'ready',
  life: 0,
});
const RESULT: SymbolSearchResult = { hits: [], more: false };

interface Call {
  method: string;
  params: unknown;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

function setup(initial: ProjectState = openState(summary('a.apk'))) {
  let state = initial;
  const calls: Call[] = [];
  const engine = {
    request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R> {
      return new Promise<R>((resolve, reject) => {
        calls.push({ method, params, resolve: resolve as (v: unknown) => void, reject });
        signal?.addEventListener('abort', () => {
          reject(new Error('cancelled'));
        });
      });
    },
  };
  const service = new SymbolsService({ engine, state: () => state });
  return {
    service,
    calls,
    setState: (s: ProjectState) => {
      state = s;
    },
  };
}

describe('SymbolsService', () => {
  it('asks the engine for the best hits', async () => {
    const { service, calls } = setup();
    const answer = service.search('BarAct');
    expect(calls[0]).toMatchObject({
      method: 'symbols/search',
      params: { query: 'BarAct', limit: SYMBOL_LIMIT },
    });
    calls[0]?.resolve(RESULT);
    expect(await answer).toEqual(RESULT);
  });

  it('cancels the search still running when a new one starts', async () => {
    const { service, calls } = setup();
    const first = service.search('Bar');
    const second = service.search('BarA');
    expect(await first).toBeNull();
    calls[1]?.resolve(RESULT);
    expect(await second).toEqual(RESULT);
  });

  it('answers null when the project changed meanwhile', async () => {
    const { service, calls, setState } = setup();
    const answer = service.search('Bar');
    setState(openState(summary('b.apk')));
    calls[0]?.resolve(RESULT);
    expect(await answer).toBeNull();
  });

  it('refuses to search without a project', async () => {
    const { service } = setup({ kind: 'none' });
    await expect(service.search('Bar')).rejects.toThrow('No APK is open.');
  });

  it('passes on what the engine could not do', async () => {
    const { service, calls } = setup();
    const answer = service.search('Bar');
    calls[0]?.reject(new Error('engine down'));
    await expect(answer).rejects.toThrow('engine down');
  });
});

describe('parseSymbolArgs', () => {
  it('takes one query, trimmed', () => {
    expect(parseSymbolArgs(['  BarAct '])).toEqual(['BarAct']);
  });

  it('refuses anything else', () => {
    expect(() => parseSymbolArgs([])).toThrow();
    expect(() => parseSymbolArgs([' '])).toThrow();
    expect(() => parseSymbolArgs([1])).toThrow();
    expect(() => parseSymbolArgs(['a', 'b'])).toThrow();
    expect(() => parseSymbolArgs(['x'.repeat(MAX_SYMBOL_QUERY + 1)])).toThrow();
    expect(() => parseSymbolArgs(['a\0b'])).toThrow();
  });
});
