import { describe, expect, it } from "vitest";
import type { CodeAnnotation } from '@shared/protocol';
import { firstUse, lostLocal, stoppedFrom } from './usages';

describe("stoppedFrom", () => {
  it("stops a search that was still starting, with nothing searched", () => {
    expect(stoppedFrom({ kind: "starting" })).toEqual({
      kind: "stopped",
      done: 0,
      total: 0,
    });
  });

  it("keeps how far a search had gone", () => {
    expect(stoppedFrom({ kind: "searching", done: 3, total: 40 })).toEqual({
      kind: "stopped",
      done: 3,
      total: 40,
    });
  });

  it("leaves a search that is already over as it is", () => {
    expect(stoppedFrom({ kind: "done", total: 2 })).toEqual({
      kind: "done",
      total: 2,
    });
    expect(stoppedFrom({ kind: "failed", error: "x" })).toEqual({
      kind: "failed",
      error: "x",
    });
  });
});

describe('lostLocal', () => {
  const changed = new Set(['La;']);

  it('drops the usages of a local whose class changed while another is in front', () => {
    expect(lostLocal('La;', changed, 'Lb;')).toBe(true);
    expect(lostLocal('La;', changed, null)).toBe(true);
  });

  it('keeps those of the class brought up to date in place, or not changed', () => {
    expect(lostLocal('La;', changed, 'La;')).toBe(false);
    expect(lostLocal('Lb;', changed, 'La;')).toBe(false);
  });
});

describe('firstUse', () => {
  const at = (start: number, nodeId: string, declaration = false): CodeAnnotation => [
    start,
    start + 1,
    'method',
    nodeId,
    declaration,
  ];

  it('is the first that is not its declaration', () => {
    const all = [at(5, 'La;->f()V', true), at(9, 'La;->g()V'), at(20, 'La;->f()V'), at(30, 'La;->f()V')];
    expect(firstUse(all, 'La;->f()V')).toBe(20);
  });

  it('is the call through a parent, or the class inside it, if it is not named', () => {
    expect(firstUse([at(4, 'Lb;->ff()V'), at(9, 'Lb;->f()V')], 'La;->f()V')).toBe(9);
    expect(firstUse([at(4, 'Lab;'), at(9, 'La$b;')], 'La;')).toBe(9);
    expect(firstUse([at(4, 'La$b;'), at(9, 'La;')], 'La;')).toBe(9);
  });

  it('is the top of the class if there is none', () => {
    expect(firstUse([at(4, 'Lb;')], 'La;->f()V')).toBe(0);
  });
});
