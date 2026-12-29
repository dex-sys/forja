// The tables of a Hermes file (S3-14): its strings and its functions, with the strings table's
// grid and filter. Everything it shows of the APK is text, never markup.
import {
  useImperativeHandle,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import type { HermesFunction, HermesString } from '@shared/protocol';
import { copyText } from '../code/copy-text';
import { formatCount } from '../format';
import type { CommandId } from '../menu/menus';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { TextField } from '../ui/TextField';
import { FailedNotice } from './FailedNotice';
import { ANONYMOUS, type HermesSnapshot, type HermesStore, type RowList } from './hermes-store';
import { Whole } from './StringsPane';
import table from './StringsPane.module.css';
import styles from './HermesPane.module.css';
import { cellOf, linesOf, spanOf, unseenSpans, type Needle } from './table-model';

const ROW_HEIGHT = 24;
const OVERSCAN = 8;

export interface HermesPaneHandle {
  /** What the menu bar can do in the table now. */
  commands(): Partial<Record<CommandId, () => void>>;
}

const TABS = [
  { id: 'strings', label: strings.hermes.strings, hint: strings.hermes.stringsHint },
  { id: 'functions', label: strings.hermes.functions, hint: strings.hermes.functionsHint },
] as const;

const number = (n: number) => (n < 0 ? '—' : formatCount(n));
const offset = (n: number) => (n < 0 ? '—' : `0x${n.toString(16)}`);

interface Column<T> {
  readonly label: string;
  readonly className: string;
  /** What is copied of a row of several. */
  readonly copy: (row: T, index: number) => string | number;
  readonly cell: (row: T, index: number, needle: Needle | null) => React.ReactNode;
}

/** A name or a string, with what the filter found and its hidden characters marked (S2-21). */
function marked(value: string, needle: Needle | null) {
  const part = cellOf(value, needle ? spanOf(value, needle) : null);
  return (
    <span className={cx(table.text)} dir="auto">
      <OddName
        text={part.text}
        matches={part.span ? [part.span] : []}
        matchClass={cx(table.match)}
        names={unseenSpans(part.text)}
      />
    </span>
  );
}

const STRING_COLUMNS: readonly Column<HermesString>[] = [
  {
    label: strings.hermes.index,
    className: cx(styles.number),
    copy: (_row, index) => index,
    cell: (_row, index) => formatCount(index),
  },
  {
    label: strings.hermes.text,
    className: cx(table.value),
    copy: (row) => row[0],
    cell: (row, _index, needle) => marked(row[0], needle),
  },
  {
    label: strings.hermes.kind,
    className: cx(styles.muted),
    copy: (row) => (row[1] ? strings.hermes.identifier : strings.hermes.string),
    cell: (row) => (row[1] ? strings.hermes.identifier : strings.hermes.string),
  },
];

const FUNCTION_COLUMNS: readonly Column<HermesFunction>[] = [
  {
    label: strings.hermes.number,
    className: cx(styles.number),
    copy: (_row, index) => index,
    cell: (_row, index) => formatCount(index),
  },
  {
    label: strings.hermes.name,
    className: cx(table.name, 'ident'),
    copy: (row) => row[0] || ANONYMOUS,
    cell: (row, _index, needle) => marked(row[0] || ANONYMOUS, needle),
  },
  {
    label: strings.hermes.params,
    className: cx(styles.number),
    copy: (row) => (row[1] < 0 ? '' : row[1]),
    cell: (row) => number(row[1]),
  },
  {
    label: strings.hermes.size,
    className: cx(styles.number),
    copy: (row) => (row[2] < 0 ? '' : row[2]),
    cell: (row) => number(row[2]),
  },
  {
    label: strings.hermes.offset,
    className: cx(styles.number),
    copy: (row) => offset(row[3]),
    cell: (row) => offset(row[3]),
  },
];

interface HermesPaneProps {
  readonly store: HermesStore;
  /** The pane's box: who focuses it gets the selected row. */
  readonly viewRef: Ref<HTMLDivElement>;
  readonly ref?: Ref<HermesPaneHandle> | undefined;
}

export function HermesPane({ store, viewRef, ref }: HermesPaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  useLayoutEffect(() => {
    store.run();
  }, [store]);
  // Choosing the other table puts another grid in place: the focus goes on in its own control.
  const switchedRef = useRef(false);
  // Each table has its own filter, selection and scroll.
  return state.tab === 'strings' ? (
    <Grid
      key="strings"
      store={store}
      state={state}
      list={store.strings}
      columns={STRING_COLUMNS}
      layout={cx(styles.strings)}
      total={state.head?.stringRows ?? 0}
      one={(row) => row[0]}
      whole={(row) => row[0]}
      switchedRef={switchedRef}
      viewRef={viewRef}
      ref={ref}
    />
  ) : (
    <Grid
      key="functions"
      store={store}
      state={state}
      list={store.functions}
      columns={FUNCTION_COLUMNS}
      layout={cx(styles.functions)}
      total={state.head?.functionRows ?? 0}
      one={(row) => row[0] || ANONYMOUS}
      switchedRef={switchedRef}
      viewRef={viewRef}
      ref={ref}
    />
  );
}

interface GridProps<T> extends HermesPaneProps {
  readonly state: HermesSnapshot;
  readonly list: RowList<T>;
  readonly columns: readonly Column<T>[];
  readonly layout: string;
  /** The rows that will have arrived. */
  readonly total: number;
  /** What copying one row gives. */
  readonly one: (row: T) => string;
  /** What the panel under the table shows of the selected row. */
  readonly whole?: (row: T) => string;
  /** The table was chosen in the other one's control, which is gone. */
  readonly switchedRef: RefObject<boolean>;
}

function Grid<T>({
  store,
  state,
  list,
  columns,
  layout,
  total,
  one,
  whole,
  switchedRef,
  viewRef,
  ref,
}: GridProps<T>) {
  const { filter, needle, shown, filtering, all, shows } = useSyncExternalStore(
    list.subscribe,
    list.snapshot,
  );
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- set before any handle is
  useImperativeHandle(viewRef, () => box.current!, []);
  const [view, setView] = useState({ top: list.scroll, height: 600 });
  const [early, setEarly] = useState(false);
  const toFocus = useRef<number | null>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (!switchedRef.current) return;
    switchedRef.current = false;
    box.current?.querySelector<HTMLElement>('[role=radio][aria-checked=true]')?.focus();
  }, [switchedRef]);

  const current = list.current();
  const range = list.range();
  const row = current === null ? undefined : list.rows[current];
  const busy = filtering || state.status === 'loading' || state.status === 'idle';

  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    const top = el.scrollTop;
    const height = el.clientHeight;
    list.keepScroll(top);
    setView((v) => (v.top === top && v.height === height ? v : { top, height }));
  };
  const listed = shown.count > 0;
  const onResize = useEffectEvent(measure);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = list.scroll;
    const observer = new ResizeObserver(onResize);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [listed, list]);
  useLayoutEffect(() => {
    if (scroller.current && list.scroll === 0) scroller.current.scrollTop = 0;
  }, [filter, list]);

  const focusDrawn = () => {
    const index = toFocus.current;
    if (index === null) return;
    const element = scroller.current?.querySelector<HTMLElement>(`[data-key="${String(index)}"]`);
    if (!element) return;
    toFocus.current = null;
    element.focus({ preventScroll: true });
  };
  useLayoutEffect(focusDrawn);

  const focusAt = (position: number, extend = false) => {
    const el = scroller.current;
    if (!el || shown.count === 0) return;
    const at = Math.max(0, Math.min(shown.count - 1, position));
    const top = at * ROW_HEIGHT;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) {
      el.scrollTop = top + ROW_HEIGHT - el.clientHeight;
    }
    const index = shown.at(at);
    toFocus.current = index;
    list.forgetWanted();
    list.select(index, extend);
    measure();
    requestAnimationFrame(focusDrawn);
  };
  const focusRow = () => {
    toFocus.current = current;
    focusDrawn();
    requestAnimationFrame(focusDrawn);
  };
  const bringToSight = () => {
    if (current === null) return;
    const el = scroller.current;
    const top = shown.positionOf(current) * ROW_HEIGHT;
    if (el && (top < el.scrollTop || top + ROW_HEIGHT > el.scrollTop + el.clientHeight)) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 2);
    }
    measure();
  };
  const focusRows = () => {
    if (current === null) return;
    bringToSight();
    focusRow();
  };
  // The box held the focus while there was no row to take it.
  const onRows = useEffectEvent(() => {
    if (document.activeElement === box.current) focusRows();
  });
  useLayoutEffect(() => {
    if (listed) onRows();
  }, [listed]);

  // The row a search found. Only a focus in the pane goes to it: it may arrive late.
  const onShow = useEffectEvent(() => {
    if (current === null || !scroller.current || !list.takeShow()) return;
    bringToSight();
    if (box.current?.contains(document.activeElement)) focusRow();
  });
  useLayoutEffect(() => {
    if (listed) onShow();
  }, [listed, shows]);

  const focusFilter = () => {
    input.current?.focus();
    input.current?.select();
  };

  const copy = () => {
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && detail.current?.contains(selection.anchorNode)) {
      copyText(selection.toString());
      return;
    }
    const waiting = list.snapshot().all && busy;
    setEarly(waiting);
    if (waiting) return;
    const rows = list.selected();
    const [only] = rows;
    if (rows.length === 1 && only !== undefined) copyText(one(only));
    else if (rows.length > 1) {
      const indexes = new Map<T, number>();
      const found = list.range();
      for (let i = found?.[0] ?? 0; i <= (found?.[1] ?? -1); i++) {
        const index = list.snapshot().shown.at(i);
        const item = list.rows[index];
        if (item !== undefined) indexes.set(item, index);
      }
      const lines = linesOf(rows, (r) => columns.map((c) => c.copy(r, indexes.get(r) ?? 0)));
      // The browser lets the page copy for a few seconds after the key: far more than it takes.
      void lines.then(copyText);
    }
  };

  useImperativeHandle(ref, () => ({
    commands: () => ({
      find: focusFilter,
      ...(row !== undefined && {
        copy,
        selectAll: () => {
          list.selectAll();
          focusRows();
        },
      }),
    }),
  }));

  const onListKey = (e: ReactKeyboardEvent) => {
    const key = (e.target as HTMLElement).dataset.key;
    if (key === undefined) return;
    if (matches(e, 'copy')) copy();
    else if (matches(e, 'selectAll')) list.selectAll();
    else if (e.ctrlKey || e.altKey || e.metaKey) return;
    else {
      const at = shown.positionOf(Number(key));
      const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1);
      const to = {
        ArrowUp: at - 1,
        ArrowDown: at + 1,
        PageUp: at - page,
        PageDown: at + page,
        Home: 0,
        End: shown.count - 1,
      }[e.key];
      if (to === undefined) return;
      focusAt(to, e.shiftKey);
    }
    e.preventDefault();
  };

  // What it handles stays here: the code pane around it has keys of its own.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    const typing = e.target === input.current;
    if (matches(e, 'find') || (matches(e, 'filter') && !typing)) {
      e.preventDefault();
      focusFilter();
      return;
    }
    if (typing && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      e.preventDefault();
      focusRows();
      return;
    }
    // Esc in the filter empties it, then goes back to the rows; from them the code pane takes it.
    if (e.key === 'Escape' && typing) {
      e.preventDefault();
      if (filter !== '') list.setFilter('');
      else focusRows();
    }
  };

  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(shown.count, Math.ceil((view.top + view.height) / ROW_HEIGHT) + OVERSCAN);
  const drawn: number[] = [];
  for (let i = first; i < last; i++) drawn.push(i);
  // The row with the focus stays in the page wherever the list is scrolled to.
  const at = current === null ? -1 : shown.positionOf(current);
  if (at >= 0 && at < first) drawn.unshift(at);
  else if (at >= last) drawn.push(at);

  const functions = state.tab === 'functions';
  const count =
    state.status === 'loading'
      ? strings.table.reading(formatCount(list.rows.length), formatCount(total))
      : needle
        ? strings.table.shown(formatCount(shown.count), formatCount(list.rows.length)) +
          (filtering ? '…' : '')
        : '';
  const empty =
    state.status === 'failed'
      ? null
      : state.status !== 'done'
        ? shown.count === 0
          ? strings.hermes.loading
          : null
        : list.rows.length === 0
          ? strings.hermes.none
          : shown.count === 0 && !filtering
            ? strings.hermes.noMatch(filter)
            : null;
  // The whole count is on screen in the summary: here it is what says that it has been read.
  const counted = functions ? strings.hermes.functionCount : strings.table.count;
  const announced =
    state.status === 'loading'
      ? strings.hermes.loading
      : busy || state.status !== 'done'
        ? ''
        : count || counted(list.rows.length, formatCount(list.rows.length));
  const label = functions ? strings.hermes.functions : strings.hermes.strings;

  return (
    <div
      ref={box}
      tabIndex={-1}
      className={cx(table.pane)}
      role="group"
      aria-label={strings.hermes.region}
      data-own-filter
      onKeyDown={onKeyDown}
      onPointerDown={() => {
        pressed.current = true;
        setTimeout(() => {
          pressed.current = false;
        }, 0);
      }}
      onFocus={(e) => {
        if (e.target !== e.currentTarget) return;
        // A press on a header or on a text: the list stays where it is.
        if (pressed.current) focusRow();
        else focusRows();
      }}
    >
      <div className={cx(table.bar)}>
        <Segmented<HermesSnapshot['tab']>
          label={strings.hermes.tables}
          options={TABS}
          selected={state.tab}
          onChange={(tab) => {
            switchedRef.current = true;
            store.setTab(tab);
          }}
        />
        <div className={cx(table.filter)}>
          <TextField
            label={functions ? strings.hermes.filterFunctions : strings.hermes.filterStrings}
            hideLabel
            placeholder={functions ? strings.hermes.filterFunctions : strings.hermes.filterStrings}
            value={filter}
            onChange={(text) => {
              list.setFilter(text);
            }}
            inputRef={input}
          />
        </div>
        {/* As in the strings table. */}
        <p className={cx(table.count)} aria-hidden="true">
          {count}
        </p>
        <p className="visually-hidden" role="status">
          {announced}
        </p>
        {state.head && (
          <p className={cx(table.count)}>
            {strings.hermes.summary(
              state.head.version,
              state.head.functionCount,
              formatCount(state.head.functionCount),
              state.head.stringCount,
              formatCount(state.head.stringCount),
            )}
          </p>
        )}
      </div>
      {state.head?.cut && (
        <p className={cx(table.notice)} role="note">
          {strings.hermes.cut}
        </p>
      )}
      {early && all && busy && (
        <p className={cx(table.notice)} role="alert">
          {strings.hermes.early}
        </p>
      )}
      {state.status === 'failed' && (
        <FailedNotice
          text={state.error === null ? strings.hermes.unfinished : strings.hermes.failed(state.error)}
          onRetry={() => {
            store.retry();
          }}
        />
      )}
      <div className={cx(table.body)}>
        {empty !== null && <p className={cx(table.empty)}>{empty}</p>}
        {listed && (
          <div
            role="grid"
            aria-label={label}
            aria-rowcount={shown.count + 1}
            aria-multiselectable="true"
            className={cx(table.grid)}
          >
            <div role="rowgroup">
              <div role="row" aria-rowindex={1} className={cx(table.row, table.head, layout)}>
                {columns.map((c) => (
                  <div key={c.label} role="columnheader" className={cx(table.cell)}>
                    {c.label}
                  </div>
                ))}
              </div>
            </div>
            <div
              ref={scroller}
              role="rowgroup"
              className={cx(table.list)}
              onScroll={measure}
              onKeyDown={onListKey}
            >
              <div
                role="presentation"
                className={cx(table.canvas)}
                style={{ height: shown.count * ROW_HEIGHT }}
              >
                {drawn.map((position) => {
                  const index = shown.at(position);
                  const item = list.rows[index];
                  if (item === undefined) return null;
                  const selected =
                    range !== null && position >= range[0] && position <= range[1];
                  return (
                    <div
                      key={index}
                      role="row"
                      className={cx(table.row, table.item, layout)}
                      style={{ top: position * ROW_HEIGHT }}
                      aria-rowindex={position + 2}
                      aria-selected={selected}
                      data-selected={selected || undefined}
                      data-key={index}
                      tabIndex={index === current ? 0 : -1}
                      onFocus={() => {
                        const now = list.snapshot();
                        if (now.current !== index && now.anchor === null && !now.all) {
                          list.select(index);
                        }
                      }}
                      onMouseDown={(e) => {
                        // Its focus would select the row alone, and lose the range.
                        if (e.shiftKey) e.preventDefault();
                      }}
                      onClick={(e) => {
                        list.forgetWanted();
                        list.select(index, e.shiftKey);
                        e.currentTarget.focus({ preventScroll: true });
                      }}
                    >
                      {columns.map((c) => (
                        <div key={c.label} role="gridcell" className={cx(table.cell, c.className)}>
                          {c.cell(item, index, needle)}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
      {whole && row !== undefined && listed && (
        <div
          ref={detail}
          className={cx(table.detail)}
          role="region"
          aria-label={strings.table.detail}
          tabIndex={0}
        >
          <Whole text={whole(row)} />
        </div>
      )}
    </div>
  );
}
