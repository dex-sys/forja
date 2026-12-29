import { describe, expect, it } from 'vitest';
import type { ProjectState } from '@shared/project';
import { ErrorCodes, type ProjectSummary, type TreeNode } from '@shared/protocol';
import { parseUsagesArgs, parseUsagesInArgs, UsagesService } from './usages-service';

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
const A: TreeNode = { id: 'Lcom/a/A;', kind: 'class', name: 'A', hasChildren: false };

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
  const service = new UsagesService({ engine, state: () => state });
  return {
    service,
    calls,
    setState: (s: ProjectState) => {
      state = s;
    },
  };
}

describe('UsagesService', () => {
  it('starts a search, then searches class by class', async () => {
    const { service, calls } = setup();
    const found = service.find('Lcom/a/A;->f:I');
    expect(calls[0]).toMatchObject({
      method: 'node/usages',
      params: { nodeId: 'Lcom/a/A;->f:I', everywhere: false },
    });
    calls[0]?.resolve({ classes: [A], partial: true, used: [A.id] });
    const search = await found;
    expect(search?.classes).toEqual([A]);
    expect(search?.partial).toBe(true);
    const inA = service.usagesIn(search?.search ?? -1, 'Lcom/a/A;->f:I', 'Lcom/a/A;');
    expect(calls[1]).toMatchObject({
      method: 'node/usagesIn',
      params: { nodeId: 'Lcom/a/A;->f:I', classId: 'Lcom/a/A;' },
    });
    calls[1]?.resolve({ classId: 'Lcom/a/A;', places: [] });
    await expect(inA).resolves.toEqual({ classId: 'Lcom/a/A;', places: [] });
  });

  it('a new search cancels the previous one and its classes answer null', async () => {
    const { service, calls } = setup();
    const first = service.find('Lcom/a/A;');
    calls[0]?.resolve({ classes: [A] });
    const search = await first;
    const pending = service.usagesIn(search?.search ?? -1, 'Lcom/a/A;', 'Lcom/a/A;');
    void service.find('Lcom/a/B;');
    expect(calls[1]?.signal?.aborted).toBe(true);
    calls[1]?.reject({ code: ErrorCodes.RequestCancelled, message: 'cancelled' });
    await expect(pending).resolves.toBeNull();
    // Asking later for the old search sends nothing.
    await expect(service.usagesIn(search?.search ?? -1, 'Lcom/a/A;', 'Lcom/a/A;')).resolves.toBeNull();
    expect(calls).toHaveLength(3);
  });

  it('stop cancels what is in the engine', async () => {
    const { service, calls } = setup();
    const found = service.find('Lcom/a/A;');
    service.stop();
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.resolve({ classes: [A] });
    await expect(found).resolves.toBeNull();
  });

  it('answers null for another project, and refuses without one', async () => {
    const { service, calls, setState } = setup();
    const found = service.find('Lcom/a/A;');
    setState(openState(summary('b.apk')));
    calls[0]?.resolve({ classes: [A] });
    await expect(found).resolves.toBeNull();
    setState({ kind: 'none' });
    await expect(service.find('Lcom/a/A;')).rejects.toThrow('No APK is open.');
  });

  it('passes engine errors on', async () => {
    const { service, calls } = setup();
    const found = service.find('Lcom/Nope;');
    calls[0]?.reject({ code: ErrorCodes.NodeNotFound, message: 'Unknown node' });
    await expect(found).rejects.toMatchObject({ code: ErrorCodes.NodeNotFound });
  });
});

describe('parseUsagesArgs', () => {
  it('takes a node id and whether to search everywhere', () => {
    expect(parseUsagesArgs(['Lcom/a/A;', true])).toEqual(['Lcom/a/A;', true]);
    expect(() => parseUsagesArgs(['Lcom/a/A;'])).toThrow();
    expect(() => parseUsagesArgs(['Lcom/a/A;', 'yes'])).toThrow();
  });
});

describe('parseUsagesInArgs', () => {
  it('takes a search number, a node id and a class id', () => {
    expect(parseUsagesInArgs([3, 'Lcom/a/A;->f:I', 'Lcom/a/A;'])).toEqual([3, 'Lcom/a/A;->f:I', 'Lcom/a/A;']);
  });
  it('refuses anything else', () => {
    expect(() => parseUsagesInArgs(['3', 'a', 'b'])).toThrow();
    expect(() => parseUsagesInArgs([1.5, 'a', 'b'])).toThrow();
    expect(() => parseUsagesInArgs([1, 'a'])).toThrow();
    expect(() => parseUsagesInArgs([1, 'a', ''])).toThrow();
  });
});
