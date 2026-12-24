import { describe, expect, it } from "vitest";
import { lostLocal, stoppedFrom } from './usages';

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
