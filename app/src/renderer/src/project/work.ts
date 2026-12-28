// The part of the work the window makes (S3-02): the code tabs, as the project file keeps them,
// and back.
import {
  isText,
  MAX_TABS,
  MAX_TEXT,
  TAB_KINDS,
  type TabWork,
  type TreeWork,
  type UiWork,
} from '@shared/project-file';
import type { CodeTarget, CodeViewKind, Position } from '../code/code-model';
import type { Visit } from '../code/history';
import { isCodeNode, noTabs, type OpenTab, type TabSet } from '../code/tabs';

/** The caret and the first line in sight that a target holds in `view`, if it holds them. */
function placeIn(
  target: CodeTarget | null,
  view: CodeViewKind,
): (Partial<Position> & { readonly top?: number }) | undefined {
  if (!target || !('at' in target) || (target.view ?? 'java') !== view) return undefined;
  const { position, top } = target;
  return position || top !== undefined ? { ...position, ...(top !== undefined && { top }) } : undefined;
}

/**
 * The tabs as the file keeps them. `here`: the code on screen and where its caret is. Graphs are
 * left out; with one in front, the nearest code tab is the active one.
 */
export function workOf(set: TabSet<CodeTarget>, here: Visit<CodeTarget> | null): UiWork {
  const tabs: TabWork[] = [];
  const at = set.tabs.findIndex((t) => t.id === set.active);
  let active: number | null = null;
  let distance = Infinity;
  for (const [i, tab] of set.tabs.entries()) {
    const { node } = tab;
    if (!isCodeNode(node)) continue;
    const kind = TAB_KINDS.find((k) => k === node.kind);
    // One the file would not take costs that tab, not the work of all.
    if (!kind || !isText(tab.classId)) continue;
    // To the right first, as closing does.
    const away = i >= at ? i - at : at - i + 0.5;
    if (at >= 0 && away < distance) {
      distance = away;
      active = tabs.length;
    }
    const target = here?.node === node ? here.target : tab.target;
    const place = placeIn(target, tab.view) ?? placeIn(tab.target, tab.view);
    tabs.push({
      node: tab.classId,
      kind,
      name: tab.name.replaceAll('\0', '').slice(0, MAX_TEXT),
      view: tab.view,
      fixed: tab.fixed,
      ...place,
    });
  }
  if (tabs.length <= MAX_TABS) return { tabs, active };
  // More than a project keeps: those around the active one.
  const from = Math.max(0, Math.min((active ?? 0) - MAX_TABS / 2, tabs.length - MAX_TABS));
  return {
    tabs: tabs.slice(from, from + MAX_TABS),
    active: active === null ? null : active - from,
  };
}

function tabFrom(work: TabWork, id: number, fixed: boolean): OpenTab<CodeTarget> {
  const { node, kind, name, view, line, column, top } = work;
  return {
    id,
    node: { id: node, kind, name, hasChildren: false },
    classId: node,
    name,
    view,
    fixed,
    target:
      line === undefined && top === undefined
        ? null
        : {
            at: 0,
            view,
            position: { line: line ?? 1, column: column ?? 1 },
            ...(top !== undefined && { top }),
            restored: true,
          },
  };
}

/** The work with the tree as it is now; without one (not restored yet), the file keeps its own. */
export const withTree = (ui: UiWork, tree: TreeWork | undefined): UiWork =>
  tree ? { ...ui, tree } : ui;

/** The tab set a project was left with. */
export function restore(ui: UiWork): TabSet<CodeTarget> {
  const tabs: OpenTab<CodeTarget>[] = [];
  const tops = new Map<string, string>();
  let active: number | null = null;
  let preview = false;
  for (const [i, work] of ui.tabs.entries()) {
    if (!tops.has(work.node)) {
      // At most one tab is the preview one, whatever a file says.
      tabs.push(tabFrom(work, tabs.length + 1, work.fixed || preview));
      preview ||= !work.fixed;
      tops.set(work.node, work.node);
    }
    if (i === ui.active) active = tabs.find((t) => t.classId === work.node)?.id ?? null;
  }
  if (tabs.length === 0) return noTabs;
  return { tabs, active: active ?? tabs[0]?.id ?? null, next: tabs.length + 1, tops };
}
