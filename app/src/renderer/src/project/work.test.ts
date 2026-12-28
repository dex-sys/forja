import { describe, expect, it } from 'vitest';
import { MAX_TABS, parseUiWork, type UiWork } from '@shared/project-file';
import { offsetOf, type CodeTarget } from '../code/code-model';
import { classNodeOf } from '../code/visits';
import { activeTab, fixTab, noTabs, openTab, type TabSet } from '../code/tabs';
import { restore, workOf } from './work';

const node = (name: string) => classNodeOf(`Lp/${name};`);
const spot = (line: number): CodeTarget => ({ at: 40, position: { line, column: 3 } });

function three(): TabSet<CodeTarget> {
  let set: TabSet<CodeTarget> = openTab(noTabs, node('A'), spot(2), true);
  set = openTab(set, node('B'), { at: 1, view: 'smali', position: { line: 9, column: 1 } }, true, 'smali');
  return openTab(set, node('C'), null);
}

describe('workOf', () => {
  it('keeps the tabs, their order, view, caret and the active one', () => {
    const set = three();
    const here = { node: activeTab(set)?.node ?? node('C'), target: spot(5) };
    const ui = workOf(set, here);
    expect(ui).toEqual({
      active: 2,
      tabs: [
        { node: 'Lp/A;', kind: 'class', name: 'A', view: 'java', fixed: true, line: 2, column: 3 },
        { node: 'Lp/B;', kind: 'class', name: 'B', view: 'smali', fixed: true, line: 9, column: 1 },
        { node: 'Lp/C;', kind: 'class', name: 'C', view: 'java', fixed: false, line: 5, column: 3 },
      ],
    });
    expect(parseUiWork(ui)).toEqual(ui);
  });

  it('leaves out a class whose name the file does not take, and keeps the others', () => {
    const set = openTab(three(), node('Odd\0Name'), null, true);
    const ui = workOf(set, null);
    expect(ui.tabs.map((t) => t.name)).toEqual(['A', 'B', 'C']);
    expect(ui.active).toBe(2);
    expect(parseUiWork(ui)).toEqual(ui);
  });

  it('takes no caret from the other view', () => {
    const set = openTab(noTabs as TabSet<CodeTarget>, node('A'), spot(2), true);
    const smali: TabSet<CodeTarget> = { ...set, tabs: set.tabs.map((t) => ({ ...t, view: 'smali' })) };
    expect(workOf(smali, null).tabs[0]?.line).toBeUndefined();
  });

  it('leaves graphs out, with the nearest code tab active', () => {
    const graph = {
      what: 'flow',
      id: 'graph:1',
      kind: 'graph',
      name: 'f',
      hasChildren: false,
    } as const;
    let set = three();
    set = fixTab(set, activeTab(set)?.id ?? 0);
    set = openTab(set, graph, null);
    set = openTab(set, node('D'), null, true);
    const onGraph = { ...set, active: set.tabs.find((t) => t.node.kind === 'graph')?.id ?? null };
    const ui = workOf(onGraph, null);
    expect(ui.tabs.map((t) => t.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(ui.tabs[ui.active ?? -1]?.name).toBe('D');
    expect(workOf(noTabs, null)).toEqual({ tabs: [], active: null });
  });

  it('keeps those around the active one when there are too many', () => {
    let set: TabSet<CodeTarget> = noTabs;
    for (let n = 0; n < MAX_TABS + 50; n++) set = openTab(set, node(`T${String(n)}`), null, true);
    const ui = workOf(set, null);
    expect(ui.tabs).toHaveLength(MAX_TABS);
    expect(ui.tabs[ui.active ?? -1]?.name).toBe(`T${String(MAX_TABS + 49)}`);
  });
});

describe('restore', () => {
  it('brings back what workOf kept', () => {
    const ui = workOf(three(), null);
    const set = restore(ui);
    expect(set.tabs.map((t) => [t.name, t.view, t.fixed])).toEqual([
      ['A', 'java', true],
      ['B', 'smali', true],
      ['C', 'java', false],
    ]);
    expect(activeTab(set)?.name).toBe('C');
    expect(set.tabs[1]?.target).toEqual({
      at: 0,
      view: 'smali',
      position: { line: 9, column: 1 },
      restored: true,
    });
    expect(workOf(set, null)).toEqual(ui);
  });

  it('shows a class once, with one preview tab at most', () => {
    const tab = { node: 'La;', kind: 'class', name: 'a', view: 'java', fixed: false } as const;
    const ui: UiWork = { tabs: [tab, { ...tab, node: 'Lb;' }, tab], active: 2 };
    const set = restore(ui);
    expect(set.tabs.map((t) => [t.classId, t.fixed])).toEqual([
      ['La;', false],
      ['Lb;', true],
    ]);
    expect(set.active).toBe(set.tabs[0]?.id);
    expect(openTab(set, node('Z'), null).tabs).toHaveLength(2);
    expect(restore({ tabs: [], active: null })).toBe(noTabs);
  });
});

describe('offsetOf', () => {
  it('finds a line and column, inside the code', () => {
    const code = 'ab\ncde\n\nf';
    expect(offsetOf(code, { line: 1, column: 1 })).toBe(0);
    expect(offsetOf(code, { line: 2, column: 3 })).toBe(5);
    expect(offsetOf(code, { line: 2, column: 99 })).toBe(6);
    expect(offsetOf(code, { line: 4, column: 2 })).toBe(9);
    expect(offsetOf(code, { line: 99, column: 1 })).toBe(8);
  });
});
