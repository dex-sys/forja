import { describe, expect, it } from 'vitest';
import type { ProjectState } from '@shared/project';
import { ErrorCodes, type ProjectSummary, type SearchQuery } from '@shared/protocol';
import {
  parseSearchNamesArgs,
  parseSearchStartArgs,
  parseSearchTextArgs,
  SearchService,
} from './search-service';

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
const QUERY: SearchQuery = { query: ' key ', matchCase: true, wholeWord: false, regex: false };

function setup() {
  let state = openState(summary('a.apk'));
  const calls: {
    method: string;
    params: unknown;
    signal: AbortSignal | undefined;
    resolve: (v: unknown) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const engine = {
    request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R> {
      return new Promise<R>((resolve, reject) => {
        calls.push({ method, params, signal, resolve: resolve as (v: unknown) => void, reject });
      });
    },
  };
  const service = new SearchService({ engine, state: () => state });
  return {
    service,
    calls,
    setState: (s: ProjectState) => {
      state = s;
    },
  };
}

describe('SearchService', () => {
  it('sends the search of its number with every request', async () => {
    const { service, calls } = setup();
    const search = service.start(QUERY);
    const names = service.names(search);
    const text = service.text(search, 'code', 256, 512);
    expect(calls[0]).toMatchObject({ method: 'search/names', params: { ...QUERY, limit: 500 } });
    expect(calls[1]).toMatchObject({
      method: 'search/text',
      params: { ...QUERY, scope: 'code', from: 256, to: 512 },
    });
    calls[0]?.resolve({ hits: [], more: false });
    calls[1]?.resolve({ groups: [], next: 512, total: 900, failed: 0, partial: 0 });
    await expect(names).resolves.toEqual({ hits: [], more: false });
    await expect(text).resolves.toMatchObject({ next: 512 });
  });

  it('a new search cancels the previous one, which answers null', async () => {
    const { service, calls } = setup();
    const first = service.start(QUERY);
    const pending = service.text(first, 'code', 0, 256);
    const second = service.start(QUERY);
    expect(second).not.toBe(first);
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.reject({ code: ErrorCodes.RequestCancelled });
    await expect(pending).resolves.toBeNull();
    await expect(service.names(first)).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('stop cancels what is in the engine', async () => {
    const { service, calls } = setup();
    const pending = service.names(service.start(QUERY));
    service.stop();
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.resolve({ hits: [], more: false });
    await expect(pending).resolves.toBeNull();
  });

  it('answers null for another project, and refuses without one', async () => {
    const { service, calls, setState } = setup();
    const pending = service.names(service.start(QUERY));
    setState(openState(summary('b.apk')));
    calls[0]?.resolve({ hits: [], more: false });
    await expect(pending).resolves.toBeNull();
    setState({ kind: 'none' });
    expect(() => service.start(QUERY)).toThrow('No APK is open.');
  });

  it('passes on no more places than a search keeps', async () => {
    const { service, calls } = setup();
    const search = service.start(QUERY);
    const places = Array.from({ length: 100 }, () => ({}));
    const groups = Array.from({ length: 99 }, (_, index) => ({ index, places }));
    const answer = (more: unknown[]) => ({ groups: more, next: 256, total: 900, failed: 0, partial: 0 });
    const first = service.text(search, 'code', 0, 256);
    calls[0]?.resolve(answer(groups));
    expect((await first)?.groups).toHaveLength(99);
    const second = service.text(search, 'code', 256, 512);
    calls[1]?.resolve(answer([{ index: 99, places: places.slice(0, 60) }, { index: 100, places }]));
    expect((await second)?.groups.map((g) => g.places.length)).toEqual([60, 40]);
    const third = service.text(search, 'code', 512, 768);
    calls[2]?.resolve(answer(groups));
    expect((await third)?.groups).toEqual([]);
  });

  it('passes engine errors on', async () => {
    const { service, calls } = setup();
    const pending = service.names(service.start(QUERY));
    calls[0]?.reject({ code: ErrorCodes.InvalidParams, message: 'Not a valid regular expression' });
    await expect(pending).rejects.toMatchObject({ code: ErrorCodes.InvalidParams });
  });
});

describe('search arguments', () => {
  it('takes a query with its spaces and three options', () => {
    expect(parseSearchStartArgs([{ ...QUERY, extra: 1 }])).toEqual([QUERY]);
    for (const query of ['', '   ', 'a\nb', 'x'.repeat(513), 7]) {
      expect(() => parseSearchStartArgs([{ ...QUERY, query }])).toThrow();
    }
    expect(() => parseSearchStartArgs([{ ...QUERY, regex: 'no' }])).toThrow();
    expect(() => parseSearchStartArgs(['key'])).toThrow();
  });
  it('takes a search number', () => {
    expect(parseSearchNamesArgs([3])).toEqual([3]);
    expect(() => parseSearchNamesArgs([1.5])).toThrow();
    expect(() => parseSearchNamesArgs([])).toThrow();
  });
  it('takes a scope and a range of at most 256 items', () => {
    expect(parseSearchTextArgs([1, 'resources', 0, 256])).toEqual([1, 'resources', 0, 256]);
    expect(() => parseSearchTextArgs([1, 'names', 0, 1])).toThrow();
    expect(() => parseSearchTextArgs([1, 'code', -1, 1])).toThrow();
    expect(() => parseSearchTextArgs([1, 'code', 1, 1])).toThrow();
    expect(() => parseSearchTextArgs([1, 'code', 0, 257])).toThrow();
  });
});
