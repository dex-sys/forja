import { describe, expect, it } from 'vitest';
import type { ProjectState } from '@shared/project';
import type { ClassCodeResult, ProjectSummary } from '@shared/protocol';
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
});
const CODE: ClassCodeResult = {
  classId: 'Lcom/a/A;',
  code: 'class A {}',
  annotations: [[6, 7, 'class', 'Lcom/a/A;', true]],
};

function setup(initial: ProjectState = openState(summary('a.apk'))) {
  let state = initial;
  const calls: { method: string; params: unknown; resolve: (v: unknown) => void }[] = [];
  const engine = {
    request<R>(method: string, params?: object): Promise<R> {
      return new Promise<R>((resolve) => {
        calls.push({ method, params, resolve: resolve as (v: unknown) => void });
      });
    },
  };
  const service = new CodeService({ engine, state: () => state });
  return {
    service,
    calls,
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

  it('answers null if another project opened meanwhile', async () => {
    const { service, calls, setState } = setup();
    const answer = service.classCode('Lcom/a/A;');
    setState(openState(summary('b.apk')));
    calls[0]?.resolve(CODE);
    await expect(answer).resolves.toBeNull();
  });

  it('refuses when no APK is open', async () => {
    const { service, calls } = setup({ kind: 'none' });
    await expect(service.classCode('Lcom/a/A;')).rejects.toThrow('No APK is open.');
    expect(calls).toHaveLength(0);
  });
});
