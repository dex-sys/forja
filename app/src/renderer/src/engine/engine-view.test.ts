import { describe, expect, it } from 'vitest';
import type { EngineStatus } from '@shared/engine-status';
import { describeEngine } from './engine-view';

const engine = { version: '0.1.0', javaVersion: '25.0.5+11-LTS', pid: 1 };

describe('describeEngine', () => {
  it('shows no alert while starting or ready', () => {
    expect(describeEngine({ state: 'starting' })).toEqual({
      tone: 'busy',
      label: 'Starting engine…',
    });
    expect(describeEngine({ state: 'ready', engine })).toEqual({
      tone: 'ok',
      label: 'Engine 0.1.0 · Java 25.0.5',
    });
  });

  it('offers a restart after a crash, explaining how it ended', () => {
    const byCode: EngineStatus = { state: 'crashed', exitCode: 137, signal: null, stderrTail: [] };
    const bySignal: EngineStatus = {
      state: 'crashed',
      exitCode: null,
      signal: 'SIGKILL',
      stderrTail: [],
    };
    expect(describeEngine(byCode).alert).toEqual({
      title: 'The engine stopped unexpectedly',
      detail: 'It exited with code 137.',
      canRestart: true,
    });
    expect(describeEngine(bySignal).alert?.detail).toBe('It was terminated by SIGKILL.');
  });

  it('does not offer a restart for a protocol mismatch', () => {
    const view = describeEngine({ state: 'incompatible', message: 'app 0.1, engine 1.0' });
    expect(view.tone).toBe('danger');
    expect(view.alert).toMatchObject({ detail: 'app 0.1, engine 1.0', canRestart: false });
  });

  it('passes the reason through when the engine is unavailable', () => {
    const view = describeEngine({ state: 'unavailable', message: 'No Java found.' });
    expect(view.alert).toMatchObject({ detail: 'No Java found.', canRestart: true });
  });
});
