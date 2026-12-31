import { describe, expect, it, vi } from 'vitest';
import type { ProjectState } from '@shared/project';
import type { ClassProgress } from '@shared/code';
import {
  ErrorCodes,
  type ClassCodeResult,
  type ProgressParams,
  type ProjectSummary,
} from '@shared/protocol';
import { CodeService } from './code-service';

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
const CODE: ClassCodeResult = {
  classId: 'Lcom/a/A;',
  code: 'class A {}',
  annotations: [[6, 7, 'class', 'Lcom/a/A;', true]],
};

function setup(initial: ProjectState = openState(summary('a.apk'))) {
  let state = initial;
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
  let tell: (p: ProgressParams) => void = () => undefined;
  const told: ClassProgress[] = [];
  const service = new CodeService({
    engine: {
      ...engine,
      onProgress: (listener) => {
        tell = listener;
        return () => undefined;
      },
    },
    state: () => state,
    onProgress: (p) => told.push(p),
  });
  return {
    service,
    calls,
    told,
    tell: (token: unknown, percentage?: number) => {
      tell({ token: String(token), value: { kind: 'report', ...(percentage !== undefined && { percentage }) } });
    },
    setState: (s: ProjectState) => {
      state = s;
    },
  };
}

describe('CodeService', () => {
  it('asks the engine for the code of a class', async () => {
    const { service, calls } = setup();
    const answer = service.classCode('Lcom/a/A$B;');
    expect(calls[0]).toMatchObject({ method: 'class/code', params: { classId: 'Lcom/a/A$B;' } });
    calls[0]?.resolve(CODE);
    await expect(answer).resolves.toEqual(CODE);
  });

  it('says how far the class on its way to the screen is, and no other (#263)', async () => {
    const { service, calls, told, tell } = setup();
    const token = (n: number) => (calls[n]?.params as { progressToken: string }).progressToken;
    const first = service.classCode('Lcom/a/A;');
    tell(token(0), 10);
    tell(token(0));
    tell('open-0', 50);
    const second = service.classCode('Lcom/a/B;');
    expect(token(1)).not.toBe(token(0));
    // jadx goes on with the one that was left.
    tell(token(0), 60);
    calls[0]?.reject(new Error('cancelled'));
    await first;
    tell(token(1), 20);
    calls[1]?.resolve(CODE);
    await second;
    tell(token(1), 99);
    expect(told).toEqual([
      { classId: 'Lcom/a/A;', whole: 0.1 },
      { classId: 'Lcom/a/B;', whole: 0.2 },
    ]);
  });

  it('answers null if another project opened meanwhile', async () => {
    const { service, calls, setState } = setup();
    const answer = service.classCode('Lcom/a/A;');
    setState(openState(summary('b.apk')));
    calls[0]?.resolve(CODE);
    await expect(answer).resolves.toBeNull();
  });

  it('cancels the previous request when a new one comes; the old one answers null', async () => {
    const { service, calls } = setup();
    const first = service.classCode('Lcom/a/A;');
    const second = service.classCode('Lcom/a/B;');
    expect(calls[0]?.signal?.aborted).toBe(true);
    expect(calls[1]?.signal?.aborted).toBe(false);
    calls[0]?.resolve(CODE);
    calls[1]?.resolve({ ...CODE, classId: 'Lcom/a/B;' });
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toMatchObject({ classId: 'Lcom/a/B;' });
  });

  it('asks for the smali of a class, and Java and smali cancel each other (S2-09)', async () => {
    const { service, calls } = setup();
    const java = service.classCode('Lcom/a/A;');
    const smali = service.classSmali('Lcom/a/A$B;');
    expect(calls[1]).toMatchObject({ method: 'class/smali', params: { classId: 'Lcom/a/A$B;' } });
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.resolve(CODE);
    calls[1]?.resolve({ ...CODE, code: '.class public La/A;' });
    await expect(java).resolves.toBeNull();
    await expect(smali).resolves.toMatchObject({ code: '.class public La/A;' });
    const back = service.classCode('Lcom/a/A;');
    expect(calls[2]).toMatchObject({ method: 'class/code' });
    calls[2]?.resolve(CODE);
    await expect(back).resolves.toEqual(CODE);
  });

  it('asks for the smali beside the code on screen: only another one of its kind cancels it', async () => {
    const { service, calls } = setup();
    const java = service.classCode('Lcom/a/A;');
    const beside = service.smaliBeside('Lcom/a/B;');
    expect(calls[1]).toMatchObject({ method: 'class/smali', params: { classId: 'Lcom/a/B;' } });
    expect(calls[0]?.signal?.aborted).toBe(false);
    void service.classSmali('Lcom/a/C;');
    expect(calls[1]?.signal?.aborted).toBe(false);
    const next = service.smaliBeside('Lcom/a/D;');
    expect(calls[1]?.signal?.aborted).toBe(true);
    for (const call of calls) call.resolve(CODE);
    await expect(java).resolves.toBeNull(); // of the smali on screen, asked for after it
    await expect(beside).resolves.toBeNull();
    await expect(next).resolves.toEqual(CODE);
  });

  it('asks for a file of resources, which cancels the class on screen (S2-10)', async () => {
    const { service, calls } = setup();
    const java = service.classCode('Lcom/a/A;');
    const file = service.resourceContent('res:AndroidManifest.xml');
    expect(calls[1]).toMatchObject({
      method: 'resource/content',
      params: { nodeId: 'res:AndroidManifest.xml' },
    });
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.resolve(CODE);
    calls[1]?.resolve({ nodeId: 'res:AndroidManifest.xml', show: 'text', code: '<manifest/>' });
    await expect(java).resolves.toBeNull();
    await expect(file).resolves.toMatchObject({ code: '<manifest/>' });
    const back = service.classCode('Lcom/a/A;');
    expect(calls[1]?.signal?.aborted).toBe(false);
    calls[2]?.resolve(CODE);
    await expect(back).resolves.toEqual(CODE);
  });

  it('answers null when the engine cancelled the request', async () => {
    const { service, calls } = setup();
    const answer = service.classCode('Lcom/a/A;');
    calls[0]?.reject(Object.assign(new Error('cancelled'), { code: ErrorCodes.RequestCancelled }));
    await expect(answer).resolves.toBeNull();
  });

  it('passes on the other errors of the engine', async () => {
    const { service, calls } = setup();
    const answer = service.classCode('Lcom/a/A;');
    calls[0]?.reject(Object.assign(new Error('Internal engine error'), { code: -32603 }));
    await expect(answer).rejects.toThrow('Internal engine error');
  });

  it('refuses when no APK is open', async () => {
    const { service, calls } = setup({ kind: 'none' });
    await expect(service.classCode('Lcom/a/A;')).rejects.toThrow('No APK is open.');
    expect(calls).toHaveLength(0);
  });

  it('asks for a signature without cancelling the code on screen (S3-06)', async () => {
    const { service, calls, setState } = setup();
    const code = service.classCode('Lcom/a/A;');
    const answer = service.signature('Lcom/a/A;->m()V');
    expect(calls[1]).toMatchObject({
      method: 'method/signature',
      params: { methodId: 'Lcom/a/A;->m()V' },
    });
    expect(calls[0]?.signal?.aborted).toBe(false);
    calls[0]?.resolve(CODE);
    // What its Manifest says of the processes is asked too (#260).
    const said = async (at: number, className: string, process: string | null) => {
      calls[at]?.resolve({ className });
      await vi.waitFor(() => { expect(calls[at + 1]?.method).toBe('apk/summary'); });
      calls[at + 1]?.resolve({ processes: [{ name: 'com.a:x', classes: ['com.a.A'] }] });
      return { className, process };
    };
    const first = await said(1, 'com.a.A', 'com.a:x');
    await expect(code).resolves.toEqual(CODE);
    await expect(answer).resolves.toEqual(first);
    const inner = service.signature('Lcom/a/A$B;->m()V');
    await expect(inner).resolves.toEqual(await said(3, 'com.a.A$B', 'com.a:x'));
    const other = service.signature('Lcom/a/Ab;->m()V');
    await expect(other).resolves.toEqual(await said(5, 'com.a.Ab', null));
    // Without a Manifest to read there is a hook all the same.
    const without = service.signature('Lcom/a/A;->m()V');
    calls[7]?.resolve({ className: 'com.a.A' });
    await vi.waitFor(() => { expect(calls).toHaveLength(9); });
    calls[8]?.reject(new Error('no'));
    await expect(without).resolves.toEqual({ className: 'com.a.A', process: null });

    const unknown = service.signature('La/Out;->m()V');
    calls[9]?.reject({ code: ErrorCodes.NodeNotFound, message: 'Unknown node' });
    await expect(unknown).resolves.toBe('unknown');
    const failed = service.signature('Lcom/a/A;->m()V');
    calls[10]?.reject(new Error('Internal engine error'));
    await expect(failed).rejects.toThrow('Internal engine error');

    const late = service.signature('Lcom/a/A;->m()V');
    setState(openState(summary('b.apk')));
    calls[11]?.resolve({ className: 'com.a.A' });
    await vi.waitFor(() => { expect(calls).toHaveLength(13); });
    calls[12]?.resolve({ processes: [] });
    await expect(late).resolves.toBeNull();
  });
});
