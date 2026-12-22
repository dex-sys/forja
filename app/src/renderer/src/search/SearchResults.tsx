// The results of a search (S2-07), in one virtualized tree grid: Names, Code and Resources, then
// the classes and files, then their lines. Its own list, not React Aria's Tree: that one draws
// every row on screen again, without a break, each time results arrive, which is a long task while
// the engine is busy (RNF-01). Same roles and keys.
import {
  memo,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import type { TreeNode } from '@shared/protocol';
import type { CodeTarget } from '../code/code-model';
import { GroupContent, PlaceContent, ResultRow } from '../code/ResultRows';
import { formatCount, packageName } from '../format';
import { RESOURCE_PREFIX } from '../project/tree/node-kinds';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { FileGlyph, fileGlyphKind } from '../ui/FileGlyph';
import { isGlyphKind, KindGlyph } from '../ui/KindGlyph';
import { spansOf } from '../ui/odd-chars';
import { OddName } from '../ui/OddName';
import { treeClass, Twisty, twistyButtonClass } from '../ui/TreeRow';
import { COUNT_CAP, type SectionKind } from './model';
import { destinationOf, keyStep, rowsOf, typeTo, type Row } from './rows';
import type { RunState } from './runner';
import styles from './SearchResults.module.css';

const ROW_HEIGHT = 24;
const PADDING = 4;
/** Rows drawn past each edge, so a scroll shows no gap. */
const OVERSCAN = 8;
/** Letters typed closer together than this go to one name. */
const TYPING_MS = 1000;

/** The folder of a file of the resources: `res:res/values/strings.xml` → `res/values`. */
function folderOf(node: TreeNode): string {
  const path = node.id.slice(RESOURCE_PREFIX.length);
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

const SECTION_NAME: Readonly<Record<SectionKind, string>> = {
  names: strings.search.names,
  code: strings.search.code,
  resources: strings.search.resources,
};

/** What a screen reader calls a row. */
function labelOf(row: Row): string {
  switch (row.type) {
    case 'section':
      return `${SECTION_NAME[row.kind]} ${formatCount(row.count)}`;
    case 'group':
      return `${row.group.node.name} ${whereOf(row.kind, row.group.node)}`;
    case 'name':
      return [row.hit.name, row.hit.detail, ownerOf(row.hit.owner)].filter(Boolean).join(' ');
    case 'place':
      return `${strings.usages.line(row.place.line)}: ${row.place.text}`;
    case 'more': {
      const count = formatCount(row.more) + (row.capped ? '+' : '');
      return row.kind === 'code'
        ? strings.search.moreInClass(count)
        : strings.search.moreInFile(count);
    }
  }
}

const ownerOf = (owner: string) => (owner === '' ? strings.goTo.defaultPackage : owner);
const whereOf = (kind: 'code' | 'resources', node: TreeNode) =>
  kind === 'resources' ? folderOf(node) : packageName(node.id);

/** The chevron takes no focus: the arrows stay on the rows. */
function Chevron({ onToggle }: { readonly onToggle: () => void }) {
  return (
    <span
      className={twistyButtonClass}
      aria-hidden
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
      }}
    >
      <Twisty />
    </span>
  );
}

function Content({ row, onToggle }: { readonly row: Row; readonly onToggle: () => void }) {
  const { level } = row;
  switch (row.type) {
    case 'section':
      return (
        <ResultRow level={level}>
          <Chevron onToggle={onToggle} />
          <span className={cx(styles.section)}>{SECTION_NAME[row.kind]}</span>
          <span className={cx(styles.count)}>
            {formatCount(row.count) + (row.more ? '+' : '')}
          </span>
        </ResultRow>
      );
    case 'group': {
      const { node, count } = row.group;
      return (
        <GroupContent
          level={level}
          twisty={<Chevron onToggle={onToggle} />}
          glyph={
            row.kind === 'resources' ? (
              <FileGlyph kind={fileGlyphKind(node.type)} />
            ) : (
              <KindGlyph kind={isGlyphKind(node.kind) ? node.kind : 'class'} />
            )
          }
          name={node.name}
          where={whereOf(row.kind, node)}
          count={formatCount(count) + (count >= COUNT_CAP ? '+' : '')}
        />
      );
    }
    case 'name': {
      const { hit } = row;
      return (
        <ResultRow level={level}>
          <KindGlyph kind={hit.kind} />
          <span className={cx(styles.name, 'ident')}>
            <OddName
              text={hit.name}
              matches={hit.byOriginal ? [] : spansOf(hit.marks)}
              matchClass={cx(styles.match)}
            />
            {hit.detail && (
              <span className={cx(styles.detail)}>
                <OddName text={hit.detail} />
              </span>
            )}
          </span>
          {hit.original != null && (
            <span className={cx(styles.original)}>
              {strings.goTo.inApk}{' '}
              <span className="ident">
                <OddName
                  text={hit.original}
                  matches={hit.byOriginal ? spansOf(hit.marks) : []}
                  matchClass={cx(styles.match)}
                />
              </span>
            </span>
          )}
          <span className={cx(styles.owner, 'ident')}>
            <OddName text={ownerOf(hit.owner)} />
          </span>
        </ResultRow>
      );
    }
    case 'place':
      return (
        <PlaceContent
          level={level}
          place={row.place}
          code={!row.node.id.startsWith(RESOURCE_PREFIX)}
        />
      );
    case 'more':
      return (
        <ResultRow level={level}>
          <span className={cx(styles.more)}>{labelOf(row)}</span>
        </ResultRow>
      );
  }
}

interface ItemProps {
  readonly row: Row;
  readonly top: number;
  readonly selected: boolean;
  /** The row the Tab key stops at. */
  readonly tabbable: boolean;
  readonly onSelect: (row: Row) => void;
  readonly onActivate: (row: Row) => void;
  readonly onToggle: (row: Row) => void;
  /** The row goes away holding the focus. */
  readonly onFocusLost: () => void;
}

const Item = memo(function Item({
  row,
  top,
  selected,
  tabbable,
  onSelect,
  onActivate,
  onToggle,
  onFocusLost,
}: ItemProps) {
  const element = useRef<HTMLDivElement>(null);
  // A new search empties the list, and a row can close over another: the focus would drop to
  // <body>, out of reach of the pane's keys. A layout cleanup still finds the row in the page.
  useLayoutEffect(() => {
    const row = element.current;
    return () => {
      if (row && row === document.activeElement) onFocusLost();
    };
  }, [onFocusLost]);
  return (
    <div
      ref={element}
      role="row"
      className={cx(treeClass.row, styles.item)}
      style={{ top }}
      tabIndex={tabbable ? 0 : -1}
      data-key={row.id}
      data-selected={selected || undefined}
      data-expanded={row.open === true ? true : undefined}
      aria-label={labelOf(row)}
      aria-level={row.level}
      aria-posinset={row.posinset}
      aria-setsize={row.setsize}
      aria-expanded={row.open ?? undefined}
      aria-selected={selected}
      onFocus={() => {
        onSelect(row);
      }}
      onClick={(e) => {
        e.currentTarget.focus({ preventScroll: true });
      }}
      onDoubleClick={() => {
        onActivate(row);
      }}
    >
      <div role="gridcell" className={cx(styles.cell)}>
        <Content
          row={row}
          onToggle={() => {
            onToggle(row);
          }}
        />
      </div>
    </div>
  );
});

export interface SearchResultsHandle {
  /** The focus to the first row of the list, scrolled to it. */
  focusFirst(): void;
  contains(node: Node): boolean;
}

interface SearchResultsProps {
  readonly run: RunState;
  readonly expansion: ReadonlyMap<string, boolean>;
  readonly onExpandedChange: (open: ReadonlySet<unknown>) => void;
  readonly onOpen: (node: TreeNode, target: CodeTarget | null) => void;
  /** The row with the focus is going away: it must go somewhere that stays. */
  readonly onFocusLost: () => void;
  readonly ref?: Ref<SearchResultsHandle>;
}

export function SearchResults({
  run,
  expansion,
  onExpandedChange,
  onOpen,
  onFocusLost,
  ref,
}: SearchResultsProps) {
  const { names, code, resources } = run;
  // Only what the rows are made of: the phase and the counts change nothing in them.
  const rows = useMemo(
    () => rowsOf({ names, code, resources }, expansion),
    [names, code, resources, expansion],
  );
  const list = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  // The row last focused: selected, and drawn wherever the list is, so it keeps the focus.
  const [current, setCurrent] = useState<string | null>(null);
  const toFocus = useRef<string | null>(null);
  const typed = useRef({ text: '', at: 0 });

  const measure = () => {
    const el = list.current;
    if (!el) return;
    const top = el.scrollTop;
    const height = el.clientHeight;
    setView((v) => (v.top === top && v.height === height ? v : { top, height }));
  };
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const focusRow = (index: number) => {
    const el = list.current;
    const row = rows[index];
    if (!el || !row) return;
    const top = PADDING + index * ROW_HEIGHT;
    if (top - PADDING < el.scrollTop) el.scrollTop = top - PADDING;
    else if (top + ROW_HEIGHT + PADDING > el.scrollTop + el.clientHeight) {
      el.scrollTop = top + ROW_HEIGHT + PADDING - el.clientHeight;
    }
    toFocus.current = row.id;
    setCurrent(row.id);
    measure();
    // Already drawn and current: no render will come to focus it.
    if (row.id === current) focusDrawn();
  };
  const focusDrawn = () => {
    const id = toFocus.current;
    if (id === null) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`);
    if (!row) return;
    toFocus.current = null;
    row.focus({ preventScroll: true });
  };
  useLayoutEffect(focusDrawn);

  useImperativeHandle(ref, () => ({
    focusFirst: () => {
      focusRow(0);
    },
    contains: (node) => list.current?.contains(node) ?? false,
  }));

  // The rows' handlers never change, so a row is drawn again only when it does.
  const latest = useRef({ rows, expansion, onExpandedChange, onOpen, onFocusLost });
  useLayoutEffect(() => {
    latest.current = { rows, expansion, onExpandedChange, onOpen, onFocusLost };
  });
  const [handlers] = useState(() => {
    const toggle = (row: Row) => {
      const { expansion, onExpandedChange } = latest.current;
      const open = new Set([...expansion].filter(([, on]) => on).map(([key]) => key));
      if (!open.delete(row.id)) open.add(row.id);
      onExpandedChange(open);
    };
    return {
      toggle,
      focusLost: () => {
        latest.current.onFocusLost();
      },
      select: (row: Row) => {
        setCurrent(row.id);
      },
      activate: (row: Row) => {
        const to = destinationOf(row);
        if (to) latest.current.onOpen(to.node, to.target);
        else toggle(row);
      },
    };
  });

  const at = current === null ? -1 : rows.findIndex((r) => r.id === current);
  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW_HEIGHT) + OVERSCAN);
  const drawn: number[] = [];
  for (let i = first; i < last; i++) drawn.push(i);
  // In its place among the rest, so the DOM never has to move it.
  if (at >= 0 && at < first) drawn.unshift(at);
  else if (at >= last) drawn.push(at);
  const tabbable = at >= 0 ? at : Math.min(rows.length - 1, Math.floor(view.top / ROW_HEIGHT));

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const key = (e.target as HTMLElement).dataset.key;
    const index = rows.findIndex((r) => r.id === key);
    const row = rows[index];
    if (!row) return;
    if (e.key.length === 1 && e.key !== ' ') {
      const { text, at } = typed.current;
      const now = e.timeStamp;
      typed.current = { text: (now - at < TYPING_MS ? text : '') + e.key, at: now };
      const to = typeTo(rows, index, typed.current.text);
      if (to >= 0) focusRow(to);
      return;
    }
    if (e.shiftKey) return;
    const page = Math.max(1, Math.floor((list.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1);
    const step = keyStep(rows, index, e.key, page);
    if (!step) return;
    e.preventDefault();
    if (step.type === 'focus') focusRow(step.index);
    else if (step.type === 'toggle') handlers.toggle(row);
    else handlers.activate(row);
  };

  return (
    <div
      ref={list}
      role="treegrid"
      aria-label={strings.search.results}
      aria-rowcount={rows.length}
      className={cx(treeClass.tree, styles.tree)}
      onScroll={measure}
      onKeyDown={onKeyDown}
    >
      <div
        role="presentation"
        className={cx(styles.canvas)}
        style={{ height: rows.length * ROW_HEIGHT + 2 * PADDING }}
      >
        {drawn.map((i) => {
          const row = rows[i];
          return (
            row && (
              <Item
                key={row.id}
                row={row}
                top={PADDING + i * ROW_HEIGHT}
                selected={row.id === current}
                tabbable={i === tabbable}
                onSelect={handlers.select}
                onActivate={handlers.activate}
                onToggle={handlers.toggle}
                onFocusLost={handlers.focusLost}
              />
            )
          );
        })}
      </div>
    </div>
  );
}
