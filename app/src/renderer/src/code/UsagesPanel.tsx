import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button as AriaButton,
  Collection,
  Tree,
  TreeItem,
  TreeItemContent,
  Virtualizer,
  type Key,
} from 'react-aria-components';
import type { TreeNode, UsagePlace } from '@shared/protocol';
import { formatCount, packageName } from '../format';
import { TreeLayout } from '../project/tree/tree-layout';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { isGlyphKind, KindGlyph, type GlyphKind } from '../ui/KindGlyph';
import { OddName } from '../ui/OddName';
import { treeClass } from '../ui/TreeRow';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import { countPlaces, type UsageGroup, type UsagesRequest } from './usages';
import { GroupContent, PlaceContent, RESULT_LAYOUT } from './ResultRows';
import styles from './UsagesPanel.module.css';
import { useUsages } from './useUsages';

interface UsagesPanelProps {
  readonly request: UsagesRequest;
  /** Open a usage: its class, with the caret on it. */
  readonly onOpen: (classId: string, place: UsagePlace) => void;
  /** Open the smali of a class whose Java does not show the use, where it uses the symbol. */
  readonly onOpenSmali: (classId: string, nodeId: string) => void;
  /** Esc: the focus goes back to the code; the panel stays. */
  readonly onLeave: () => void;
  readonly onClose: () => void;
  /** The same search in every class (after a partial result). */
  readonly onSearchEverywhere: () => void;
}

type Row =
  | { readonly id: string; readonly unwritten: number; readonly children: readonly Row[] }
  | { readonly id: string; readonly smaliOf: TreeNode; readonly children: readonly Row[] }
  | { readonly id: string; readonly group: UsageGroup; readonly children: readonly Row[] }
  | { readonly id: string; readonly classId: string; readonly place: UsagePlace; readonly children: readonly Row[] };

/** The row over the classes that use it only in the bytecode; no class has such an id. */
const UNWRITTEN = '#unwritten';

const GLYPH: Record<string, GlyphKind> = {
  class: 'class',
  method: 'method',
  field: 'field',
  constant: 'constant',
};

/**
 * Find usages (S2-04): the usages of a symbol, grouped by class, each with its line and the name
 * marked in it. They show as each class is searched; Stop ends the search with what was found.
 * The arrows move between them, and Enter or a click opens one in the code.
 */
export function UsagesPanel({
  request,
  onOpen,
  onOpenSmali,
  onLeave,
  onClose,
  onSearchEverywhere,
}: UsagesPanelProps) {
  const usages = useUsages(request);
  const { groups, progress, failed, partial, unwritten } = usages;
  // Every class opens as it arrives, unless the user closed it.
  const [collapsed, setCollapsed] = useState<ReadonlySet<Key>>(new Set());

  const rows = useMemo<Row[]>(
    () => [
      ...groups.map((group) => ({
        id: group.classNode.id,
        group,
        children: group.places.map((place) => ({
          id: `${group.classNode.id}@${String(place.start)}`,
          classId: group.classNode.id,
          place,
          children: [],
        })),
      })),
      ...(unwritten.length > 0
        ? [
            {
              id: UNWRITTEN,
              unwritten: unwritten.length,
              children: unwritten.map((node) => ({
                id: `${UNWRITTEN}${node.id}`,
                smaliOf: node,
                children: [],
              })),
            },
          ]
        : []),
    ],
    [groups, unwritten],
  );
  const expanded = useMemo(
    () => new Set(rows.map((r) => r.id).filter((id) => !collapsed.has(id))),
    [rows, collapsed],
  );

  // A new search takes the focus, so the arrows go through its usages from the start; the list
  // takes it from the panel once there is something in it.
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (request.again && !panel.current?.contains(document.activeElement)) return;
    panel.current?.focus();
  }, [request]);
  const running = progress.kind === 'starting' || progress.kind === 'searching';
  // What only the smali shows goes last: while it searches, a class before it may still arrive.
  const hasRows = groups.length > 0 || (!running && rows.length > 0);
  useEffect(() => {
    if (!hasRows) return;
    // On the first row, not on the list: a focused list shows no ring (RNF-08), and React Aria
    // would pick a row of its own (see S1-14). The list draws its rows a frame or two later.
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      if (document.activeElement !== panel.current) return; // the user went elsewhere
      const first = list.current?.querySelector<HTMLElement>('[role=row][data-key]');
      if (first) first.focus();
      else if (++tries < 10) frame = requestAnimationFrame(attempt);
    };
    attempt();
    return () => {
      cancelAnimationFrame(frame);
    };
    // Also when Stop goes away with the focus, which the panel takes.
  }, [hasRows, running]);

  const total = countPlaces(groups);
  let status: string;
  switch (progress.kind) {
    case 'starting':
      status = strings.usages.starting;
      break;
    case 'searching':
      status = strings.usages.searching(formatCount(progress.done), formatCount(progress.total));
      break;
    case 'failed':
      status = strings.usages.failed(progress.error);
      break;
    default:
      status =
        total === 0
          ? progress.kind === 'stopped'
            ? strings.usages.stopped
            : strings.usages.none
          : strings.usages.found(total, groups.length, {
              count: formatCount(total),
              classes: formatCount(groups.length),
            }) + (progress.kind === 'stopped' ? ` ${strings.usages.stopped}` : '');
  }
  if (unwritten.length > 0) {
    status += ` ${strings.usages.andUnwritten(unwritten.length, formatCount(unwritten.length))}`;
  }
  if (failed > 0) status += ` ${strings.usages.notSearched(formatCount(failed))}`;
  const { target } = request;
  const glyph = GLYPH[target.kind];

  return (
    <section
      ref={panel}
      // Focusable from code only: it holds the focus until the first usages arrive.
      tabIndex={-1}
      className={cx(styles.panel)}
      data-area="usages"
      aria-label={strings.usages.region}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.repeat || e.nativeEvent.defaultPrevented) return;
        if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onLeave();
      }}
    >
      <header className={cx(styles.head)}>
        <h2 className={cx(styles.title)}>
          {strings.usages.title}
          {glyph && <KindGlyph kind={glyph} />}
          <span className={cx(styles.symbol, 'ident')}>
            <OddName text={target.name} />
          </span>
        </h2>
        {/* It changes with each class: shown, and announced only at the ends (#198). */}
        <p className={cx(styles.status)} aria-hidden="true">
          {status}
        </p>
        <p className="visually-hidden" role="status">
          {running ? strings.usages.starting : status}
        </p>
        <div className={cx(styles.actions)}>
          {running && <StopButton onStop={usages.stop} />}
          <AriaButton className={cx(styles.close)} aria-label={strings.usages.close} onPress={onClose}>
            <X {...iconProps} size={14} />
          </AriaButton>
        </div>
      </header>
      {partial && (
        <div className={cx(styles.partial)} role="note">
          <p className={cx(styles.partialText)}>{strings.usages.partial}</p>
          <Button onPress={onSearchEverywhere}>{strings.usages.searchEverywhere}</Button>
        </div>
      )}
      {progress.kind === 'done' && rows.length === 0 ? (
        !partial && <p className={cx(styles.hint)}>{strings.usages.noneHint}</p>
      ) : (
        <Virtualizer layout={TreeLayout} layoutOptions={RESULT_LAYOUT}>
          <Tree
            ref={list}
            aria-label={strings.usages.listLabel(target.name)}
            escapeKeyBehavior="none"
            className={cx(treeClass.tree, styles.tree)}
            items={rows}
            selectionMode="single"
            selectionBehavior="replace"
            expandedKeys={expanded}
            onExpandedChange={(keys) => {
              setCollapsed(new Set(rows.map((r) => r.id).filter((id) => !keys.has(id))));
            }}
            onAction={(key) => {
              for (const r of rows) {
                const leaf = r.children.find((c) => c.id === key);
                if (leaf && 'place' in leaf) onOpen(leaf.classId, leaf.place);
                else if (leaf && 'smaliOf' in leaf) onOpenSmali(leaf.smaliOf.id, request.target.nodeId);
              }
            }}
          >
            {renderRow}
          </Tree>
        </Virtualizer>
      )}
    </section>
  );
}

/** Stops the search. It goes with it, and the focus it may have goes to the panel (#198). */
function StopButton({ onStop }: { readonly onStop: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  useHandOffFocus(box);
  return (
    <span ref={box}>
      <Button onPress={onStop}>{strings.usages.stop}</Button>
    </span>
  );
}

function renderRow(row: Row) {
  if ('unwritten' in row) {
    const { unwritten, unwrittenWhy } = strings.usages;
    return (
      <TreeItem
        id={row.id}
        textValue={`${unwritten}: ${unwrittenWhy}`}
        hasChildItems
        className={treeClass.row}
      >
        <TreeItemContent>
          {({ level }) => (
            <GroupContent
              level={level}
              glyph={null}
              name={unwritten}
              where={unwrittenWhy}
              count={formatCount(row.unwritten)}
              plain
            />
          )}
        </TreeItemContent>
        <Collection items={row.children}>{renderRow}</Collection>
      </TreeItem>
    );
  }
  if ('smaliOf' in row) {
    const { id, name, kind } = row.smaliOf;
    return (
      <TreeItem id={row.id} textValue={name} className={treeClass.row}>
        <TreeItemContent>
          {({ level }) => (
            <GroupContent
              level={level}
              twisty={null}
              glyph={<KindGlyph kind={isGlyphKind(kind) ? kind : 'class'} />}
              name={name}
              where={packageName(id)}
              count=""
            />
          )}
        </TreeItemContent>
      </TreeItem>
    );
  }
  if ('group' in row) {
    const { classNode, places } = row.group;
    // Usages are in classes: any other kind would be the engine's mistake.
    const kind = isGlyphKind(classNode.kind) ? classNode.kind : 'class';
    return (
      <TreeItem id={row.id} textValue={classNode.name} hasChildItems className={treeClass.row}>
        <TreeItemContent>
          {({ level }) => (
            <GroupContent
              level={level}
              glyph={<KindGlyph kind={kind} />}
              name={classNode.name}
              where={packageName(classNode.id)}
              count={formatCount(places.length)}
            />
          )}
        </TreeItemContent>
        <Collection items={row.children}>{renderRow}</Collection>
      </TreeItem>
    );
  }
  const { place } = row;
  return (
    <TreeItem
      id={row.id}
      textValue={`${strings.usages.line(place.line)}: ${place.text}`}
      className={treeClass.row}
    >
      <TreeItemContent>
        {({ level }) => <PlaceContent level={level} place={place} />}
      </TreeItemContent>
    </TreeItem>
  );
}
