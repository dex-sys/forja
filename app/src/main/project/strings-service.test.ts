import type { ProjectState } from '@shared/project';
import { ErrorCodes, Methods } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { parseHermesArgs, parseStringsArgs, parseStringsCancelArgs, StringsService } from './strings-service';

const project = { name: 'a.apk', sizeBytes: 1, sha256: 'x', classCount: 1, loadMillis: 1, jadxVersion: '1' };
const open: ProjectState = {
  kind: 'open',
  path: '/a.apk',
  project,
  roots: [],
  engine: 'ready',
  life: 0,
};

function service(answer: () => Promise<unknown>) {
  const sent: [string, unknown][] = [];
  let state: ProjectState = open;
  const table = new StringsService({
    engine: {
      request: <R>(method: string, params?: object) => {
        sent.push([method, params]);
        return answer() as Promise<R>;
      },
    },
    state: () => state,
  });
  return {
    table,
    sent,
    closeProject: () => {
      state = { kind: 'none' };
    },
  };
}

describe('the arguments of the strings table', () => {
  it('takes a request number, a language and a row', () => {
    expect(parseStringsArgs([1, '', 0])).toEqual([1, '', 0]);
    for (const bad of [[1, ''], [-1, '', 0], [1, 5, 0], [1, 'x'.repeat(101), 0], [1, '', -1], [1, '', 1e9]]) {
      expect(() => parseStringsArgs(bad)).toThrow();
    }
    expect(parseStringsCancelArgs([3])).toEqual([3]);
    for (const bad of [[], ['1'], [1, 2]]) expect(() => parseStringsCancelArgs(bad)).toThrow();
  });
});

describe('asking for the strings', () => {
  it('sends resource/strings and gives its answer', async () => {
    const run = service(() => Promise.resolve({ total: 0 }));
    await expect(run.table.get(1, 'es', 5000)).resolves.toEqual({ total: 0 });
    expect(run.sent).toEqual([[Methods.resourceStrings, { locale: 'es', from: 5000 }]]);
  });

  it('gives nothing for a cancelled request, and throws what fails', async () => {
    const cancelled = service(() =>
      Promise.reject(Object.assign(new Error('x'), { code: ErrorCodes.RequestCancelled })),
    );
    await expect(cancelled.table.get(1, '', 0)).resolves.toBeNull();
    const failed = service(() => Promise.reject(new Error('why')));
    await expect(failed.table.get(1, '', 0)).rejects.toThrow('why');
  });

  it('gives nothing once another project is open', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const run = service(() => new Promise((resolve) => (answer = resolve)));
    const asked = run.table.get(1, '', 0);
    run.closeProject();
    answer({ total: 1 });
    await expect(asked).resolves.toBeNull();
    await expect(run.table.get(2, '', 0)).rejects.toThrow('No APK is open.');
  });
});

describe('table:hermes', () => {
  it('takes a request, a resource file and a row', () => {
    expect(parseHermesArgs([1, 'res:assets/a.hbc', 0])).toEqual([1, 'res:assets/a.hbc', 0]);
    for (const args of [[1, 'Lcom/a/B;', 0], [1, 'res:a', -1], [1, 'res:a'], [1, 5, 0]]) {
      expect(() => parseHermesArgs(args)).toThrow();
    }
  });
});
