import { describe, expect, it } from 'vitest';
import { NO_SANDBOX_MESSAGE, refusesToRun } from './sandbox';

describe('refusesToRun', () => {
  it('refuses to run with --no-sandbox, whoever added it', () => {
    expect(refusesToRun((name) => name === 'no-sandbox')).toBe(true);
  });

  it('runs with the sandbox on', () => {
    expect(refusesToRun((name) => name === 'ozone-platform')).toBe(false);
  });

  it('says what to do', () => {
    expect(NO_SANDBOX_MESSAGE).toMatch(/without --no-sandbox/);
  });
});
