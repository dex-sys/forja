// The strings table (S2-11): its bar, the virtualized grid and, under it, the whole value of the
// selected row. Everything it shows of the APK is text, never markup.
import {
  memo,
  useImperativeHandle,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type Ref,
} from 'react';
import { Keyboard, Menu, MenuItem, Popover, Text } from 'react-aria-components';
import type { StringRow } from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { copyText } from '../code/copy-text';
import menuStyles from '../code/CodeMenu.module.css';
import { formatCount } from '../format';
import type { CommandId } from '../menu/menus';
import { keysOf, keysText, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { TextField } from '../ui/TextField';
import { FailedNotice } from './FailedNotice';
import styles from './StringsPane.module.css';
import {
  cellOf,
  COPY_SLICE,
  copyOf,
  copyOfMany,
  drawable,
  referenceOf,
  resourceName,
  spanOf,
  unseenSpans,
  type FilterIn,
  type Needle,
} from './table-model';
import {
  currentOf,
  isBusy,
  rangeOf,
  selectedRows,
  type TableSnapshot,
  type TableStore,
} from './table-store';

const ROW_HEIGHT = 24;
/** Rows drawn past each edge, so a scroll shows no gap. */
const OVERSCAN = 8;

const WHERE_OPTIONS = [
  { id: 'both', label: strings.table.in.both, hint: strings.table.in.bothHint },
  { id: 'name', label: strings.table.in.name, hint: strings.table.in.nameHint },
  { id: 'value', label: strings.table.in.value, hint: strings.table.in.valueHint },
] as const;

export interface StringsPaneHandle {
  /** What the menu bar can do in the table now. */
  commands(): Partial<Record<CommandId, () => void>>;
  /** The focus to the selected row, or to the pane while there is none. */
  focus(): void;
}

interface StringsPaneProps {
  readonly store: TableStore;
  /** Search is in front: the pane takes no focus. */
  readonly behind: boolean;
  /** Each change asks for the focus. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  /** The row's line in its XML. */
  readonly onOpen: (row: StringRow) => void;
  /** The usages of the row's field in `R`. */
  readonly onFindUsages: (row: StringRow) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
  readonly ref?: Ref<StringsPaneHandle>;
}

export function StringsPane({
  store,
  behind,
  focusRequest,
  history,
  onOpen,
  onFindUsages,
  onLeave,
  ref,
}: StringsPaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { loaded, shown, filter, locales, locale } = state;
  const pane = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: store.scroll, height: 600 });
  // Everything was to be copied before everything was here.
  const [early, setEarly] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; row: number } | null>(null);
  // The row to focus once drawn.
  const toFocus = useRef<number | null>(null);
  // The focus was asked for before there was any row: it goes on to one when it arrives.
  const waiting = useRef(false);

  useLayoutEffect(() => {
    store.run();
  }, [store]);

  const current = currentOf(state);
  const range = rangeOf(state);
  const row = current === null ? undefined : loaded.rows[current];

  const measure = () => {
    const el = list.current;
    if (!el) return;
    const top = el.scrollTop;
    const height = el.clientHeight;
    store.keepScroll(top);
    setView((v) => (v.top === top && v.height === height ? v : { top, height }));
  };
  // The list comes and goes with its rows: measured, and left where it was, each time it is back.
  const listed = shown.count > 0;
  const onResize = useEffectEvent(measure);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = store.scroll;
    const observer = new ResizeObserver(onResize);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [listed, store]);
  // A new filter or language starts at the top.
  useLayoutEffect(() => {
    if (list.current && store.scroll === 0) list.current.scrollTop = 0;
  }, [filter, locale, store]);

  const focusDrawn = () => {
    const index = toFocus.current;
    if (index === null) return;
    const element = list.current?.querySelector<HTMLElement>(`[data-key="${String(index)}"]`);
    if (!element) return;
    toFocus.current = null;
    element.focus({ preventScroll: true });
  };
  useLayoutEffect(focusDrawn);

  /** Selects the row at that position, scrolled into sight, and focuses it. */
  const focusAt = (position: number, extend = false) => {
    const el = list.current;
    if (!el || shown.count === 0) return;
    const at = Math.max(0, Math.min(shown.count - 1, position));
    const top = at * ROW_HEIGHT;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) {
      el.scrollTop = top + ROW_HEIGHT - el.clientHeight;
    }
    const index = shown.at(at);
    toFocus.current = index;
    store.select(index, extend);
    measure();
    requestAnimationFrame(focusDrawn);
  };
  const focusList = () => {
    if (current === null) {
      waiting.current = true;
      pane.current?.focus();
      return;
    }
    const el = list.current;
    const at = shown.positionOf(current);
    if (el) {
      const top = at * ROW_HEIGHT;
      if (top < el.scrollTop || top + ROW_HEIGHT > el.scrollTop + el.clientHeight) {
        el.scrollTop = Math.max(0, top - el.clientHeight / 2);
      }
      measure();
    }
    toFocus.current = current;
    focusDrawn();
    requestAnimationFrame(focusDrawn);
  };

  const onFocusAsked = useEffectEvent(focusList);
  useLayoutEffect(() => {
    if (!behind) onFocusAsked();
  }, [focusRequest, behind]);
  useLayoutEffect(() => {
    if (!waiting.current || current === null) return;
    waiting.current = false;
    if (document.activeElement === pane.current) onFocusAsked();
  }, [current]);

  const focusFilter = () => {
    input.current?.focus();
    input.current?.select();
  };

  /** The text selected in the panel under the table, if any. */
  const panelSelection = () => {
    const selection = document.getSelection();
    return selection && !selection.isCollapsed && detail.current?.contains(selection.anchorNode)
      ? selection.toString()
      : '';
  };
  const copy = () => {
    const picked = panelSelection();
    const now = store.snapshot();
    const rows = selectedRows(now);
    setEarly(picked === '' && now.all && isBusy(now));
    if (picked !== '') copyText(picked);
    else if (now.all && isBusy(now)) return;
    else if (rows.length > COPY_SLICE) {
      // The browser lets the page copy for a few seconds after the key: far more than it takes.
      void copyOfMany(rows).then(copyText);
    } else if (rows.length > 0) copyText(copyOf(rows));
  };

  useImperativeHandle(ref, () => ({
    focus: focusList,
    commands: () => ({
      find: focusFilter,
      ...(row && {
        copy,
        selectAll: () => {
          store.selectAll();
          focusList();
        },
      }),
      ...(row?.field && {
        usages: () => {
          onFindUsages(row);
        },
      }),
    }),
  }));

  const onListKey = (e: ReactKeyboardEvent) => {
    const key = (e.target as HTMLElement).dataset.key;
    if (key === undefined) return;
    const index = Number(key);
    const target = loaded.rows[index];
    if (!target) return;
    if (matches(e, 'copy')) copy();
    else if (matches(e, 'selectAll')) store.selectAll();
    else if (matches(e, 'stringsCopyName')) copyText(target.name);
    else if (matches(e, 'usages')) {
      if (target.field) onFindUsages(target);
    } else if (e.ctrlKey || e.altKey || e.metaKey) return;
    else if (e.key === 'Enter') {
      if (e.shiftKey) return;
      onOpen(target);
    } else {
      const at = shown.positionOf(index);
      const page = Math.max(1, Math.floor((list.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1);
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
      focusList();
      return;
    }
    if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    // In the filter it empties it, then goes back to the rows.
    e.preventDefault();
    if (!typing) onLeave();
    else if (filter.text !== '') store.setFilter({ text: '' });
    else focusList();
  };

  const openMenu = (e: ReactMouseEvent<HTMLElement>, index: number) => {
    e.preventDefault();
    const element = e.currentTarget;
    const box = element.getBoundingClientRect();
    const host = pane.current?.getBoundingClientRect();
    if (!host) return;
    element.focus({ preventScroll: true });
    // The context-menu key or Shift+F10 have no pointer: the menu opens under the row.
    const atPointer = e.clientY >= box.top && e.clientY <= box.bottom && e.clientX > 0;
    setMenu({
      x: (atPointer ? e.clientX : box.left + 24) - host.left,
      y: (atPointer ? e.clientY : box.bottom) - host.top,
      row: index,
    });
  };
  const closeMenu = () => {
    setMenu(null);
  };

  const total = loaded.total ?? 0;
  const menuRow = menu ? loaded.rows[menu.row] : undefined;
  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(shown.count, Math.ceil((view.top + view.height) / ROW_HEIGHT) + OVERSCAN);
  const drawn: number[] = [];
  for (let i = first; i < last; i++) drawn.push(i);
  // The row with the focus stays in the page wherever the list is scrolled to.
  const at = current === null ? -1 : shown.positionOf(current);
  if (at >= 0 && at < first) drawn.unshift(at);
  else if (at >= last) drawn.push(at);

  const count =
    loaded.status === 'loading'
      ? strings.table.reading(formatCount(loaded.rows.length), formatCount(total))
      : state.needle
        ? strings.table.shown(formatCount(shown.count), formatCount(loaded.rows.length)) +
          (state.filtering ? '…' : '')
        : strings.table.count(loaded.rows.length, formatCount(loaded.rows.length));
  const empty =
    loaded.status === 'failed'
      ? null
      : loaded.status !== 'done'
        ? shown.count === 0
          ? strings.table.loading
          : null
        : loaded.rows.length === 0
          ? strings.table.none
          : shown.count === 0 && !state.filtering
            ? strings.table.noMatch(filter.text)
            : null;

  return (
    <section
      ref={pane}
      tabIndex={-1}
      className={cx(styles.pane)}
      data-area="main"
      data-own-filter
      aria-label={strings.table.region}
      onKeyDown={onKeyDown}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <div className={cx(styles.filter)}>
          <TextField
            label={strings.table.filter}
            hideLabel
            placeholder={strings.table.filter}
            value={filter.text}
            onChange={(text) => {
              store.setFilter({ text });
            }}
            inputRef={input}
          />
        </div>
        <Segmented<FilterIn>
          label={strings.table.in.label}
          options={WHERE_OPTIONS}
          selected={filter.in}
          onChange={(where) => {
            store.setFilter({ in: where });
          }}
        />
        <select
          className={cx(styles.locale)}
          aria-label={strings.table.language}
          value={locale}
          disabled={!locales || locales.length === 0}
          onChange={(e) => {
            store.setLocale(e.target.value);
          }}
        >
          {(locales ?? []).every((l) => l.id !== locale) && (
            <option value={locale}>{locale || strings.table.default}</option>
          )}
          {locales?.map((l) => (
            <option key={l.id} value={l.id}>
              {strings.table.locale(l.id || strings.table.default, formatCount(l.count))}
            </option>
          ))}
        </select>
        {/* While it reads or filters it changes by itself: shown, and announced at the ends. */}
        <p className={cx(styles.count)} aria-hidden="true">
          {count}
        </p>
        <p className="visually-hidden" role="status">
          {loaded.status === 'loading' ? strings.table.loading : state.filtering ? '' : count}
        </p>
      </div>
      {loaded.left > 0 && (
        <p className={cx(styles.notice)} role="note">
          {strings.table.left(formatCount(loaded.left))}
        </p>
      )}
      {loaded.unread > 0 && (
        <p className={cx(styles.notice)} role="note">
          {strings.table.unread}
        </p>
      )}
      {early && isBusy(state) && (
        <p className={cx(styles.notice)} role="alert">
          {strings.table.early}
        </p>
      )}
      {loaded.status === 'failed' && (
        <FailedNotice
          text={loaded.error === null ? strings.table.unfinished : strings.table.failed(loaded.error)}
          onRetry={() => {
            // Its rows go and come again: the pane, which gets the focus, gives it to the first.
            waiting.current = true;
            store.retry();
          }}
        />
      )}
      <div className={cx(styles.body)}>
        {empty !== null && <p className={cx(styles.empty)}>{empty}</p>}
        {listed && (
          <div
            role="grid"
            aria-label={strings.table.region}
            aria-rowcount={shown.count + 1}
            aria-multiselectable="true"
            className={cx(styles.grid)}
          >
            <div role="rowgroup">
              <div role="row" aria-rowindex={1} className={cx(styles.row, styles.head)}>
                <div role="columnheader" className={cx(styles.cell)}>
                  {strings.table.name}
                </div>
                <div role="columnheader" className={cx(styles.cell)}>
                  {strings.table.value}
                </div>
              </div>
            </div>
            <div
              ref={list}
              role="rowgroup"
              className={cx(styles.list)}
              onScroll={measure}
              onKeyDown={onListKey}
            >
              <div
                role="presentation"
                className={cx(styles.canvas)}
                style={{ height: shown.count * ROW_HEIGHT }}
              >
                {drawn.map((position) => {
                  const index = shown.at(position);
                  const item = loaded.rows[index];
                  return (
                    item && (
                      <Row
                        key={index}
                        row={item}
                        index={index}
                        position={position}
                        needle={state.needle}
                        where={filter.in}
                        selected={
                          range !== null && position >= range[0] && position <= range[1]
                        }
                        tabbable={index === current}
                        onSelect={store}
                        onOpen={onOpen}
                        onMenu={openMenu}
                      />
                    )
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
      {row && listed && <Detail row={row} state={state} boxRef={detail} />}
      {menu && menuRow && (
        <RowMenu
          x={menu.x}
          y={menu.y}
          row={menuRow}
          onClose={closeMenu}
          onAction={(action, target) => {
            closeMenu();
            // Once the menu, which holds the focus while it is open, has gone.
            setTimeout(() => {
              if (action === 'value') copyText(target.value);
              else if (action === 'name') copyText(target.name);
              else if (action === 'reference') copyText(referenceOf(target));
              else if (action === 'usages') onFindUsages(target);
              else onOpen(target);
            }, 0);
          }}
        />
      )}
    </section>
  );
}

interface RowProps {
  readonly row: StringRow;
  readonly index: number;
  readonly position: number;
  readonly needle: Needle | null;
  readonly where: FilterIn;
  readonly selected: boolean;
  /** The row the Tab key stops at. */
  readonly tabbable: boolean;
  readonly onSelect: TableStore;
  readonly onOpen: (row: StringRow) => void;
  readonly onMenu: (e: ReactMouseEvent<HTMLElement>, index: number) => void;
}

const Row = memo(
  function Row({
    row,
    index,
    position,
    needle,
    where,
    selected,
    tabbable,
    onSelect,
    onOpen,
    onMenu,
  }: RowProps) {
    const inName = needle && where !== 'value' ? spanOf(row.name, needle) : null;
    const found = needle && where !== 'name' ? spanOf(row.value, needle) : null;
    const value = cellOf(row.value, found);
    return (
      <div
        role="row"
        className={cx(styles.row, styles.item)}
        style={{ top: position * ROW_HEIGHT }}
        aria-rowindex={position + 2}
        aria-selected={selected}
        data-selected={selected || undefined}
        data-key={index}
        tabIndex={tabbable ? 0 : -1}
        onFocus={() => {
          const { current, anchor, all } = onSelect.snapshot();
          // The focus coming back must not undo a range.
          if (current !== index && anchor === null && !all) onSelect.select(index);
        }}
        onMouseDown={(e) => {
          // Its focus would select the row alone, and lose the range before the click.
          if (e.shiftKey) e.preventDefault();
        }}
        onClick={(e) => {
          onSelect.select(index, e.shiftKey);
          e.currentTarget.focus({ preventScroll: true });
        }}
        onDoubleClick={() => {
          onOpen(row);
        }}
        onContextMenu={(e) => {
          onMenu(e, index);
        }}
      >
        <div role="gridcell" className={cx(styles.cell, styles.name, 'ident')}>
          <span className={cx(styles.text)}>
            <OddName
              text={row.name}
              matches={inName ? [inName] : []}
              matchClass={cx(styles.match)}
            />
          </span>
          {row.kind !== 'string' && (
            <span className={cx(styles.kind)}>{strings.table.kind[row.kind]}</span>
          )}
        </div>
        <div role="gridcell" className={cx(styles.cell, styles.value)}>
          <span className={cx(styles.text)} dir="auto">
            <OddName
              text={value.text}
              matches={value.span ? [value.span] : []}
              matchClass={cx(styles.match)}
              names={unseenSpans(value.text)}
            />
          </span>
          {row.cut && <span className={cx(styles.kind)}>{strings.table.cut}</span>}
        </div>
      </div>
    );
  },
  // The handlers read the store: a row is drawn again only when what it shows changes.
  (a, b) =>
    a.row === b.row &&
    a.index === b.index &&
    a.position === b.position &&
    a.needle === b.needle &&
    a.where === b.where &&
    a.selected === b.selected &&
    a.tabbable === b.tabbable,
);

/** Drawn again only for another value, and not each time the list scrolls. */
export const Whole = memo(function Whole({ text }: { readonly text: string }) {
  const part = drawable(text);
  return (
    <>
      <p className={cx(styles.whole)} dir="auto">
        <OddName text={part.text} names={unseenSpans(part.text)} />
      </p>
      {part.left > 0 && (
        <p className={cx(styles.about)}>{strings.table.hidden(formatCount(part.left))}</p>
      )}
    </>
  );
});

/** The selected row's whole value and, for another language, the default one. */
function Detail({
  row,
  state,
  boxRef,
}: {
  readonly row: StringRow;
  readonly state: TableSnapshot;
  readonly boxRef: Ref<HTMLDivElement>;
}) {
  const { locale, defaults } = state;
  const original =
    locale === ''
      ? undefined
      : defaults.rows.find((r) => r.name === row.name && r.kind === row.kind);
  return (
    <div
      ref={boxRef}
      className={cx(styles.detail)}
      role="region"
      aria-label={strings.table.detail}
      // To scroll a long value with the keyboard.
      tabIndex={0}
    >
      <p className={cx(styles.about)}>
        <span className={cx(styles.reference, 'ident')}>
          <OddName text={referenceOf(row)} />
        </span>
        <span>{strings.table.length(row.value.length, formatCount(row.value.length))}</span>
        {row.cut && <span>{strings.table.cutNote}</span>}
      </p>
      <Whole text={row.value} />
      {locale !== '' && (original !== undefined || defaults.status === 'done') && (
        <>
          <p className={cx(styles.about)}>
            {original ? strings.table.defaultValue : strings.table.noDefault}
          </p>
          {original && <Whole text={original.value} />}
        </>
      )}
    </div>
  );
}

type RowAction = 'value' | 'name' | 'reference' | 'usages' | 'show';

function RowMenu({
  x,
  y,
  row,
  onAction,
  onClose,
}: {
  readonly x: number;
  readonly y: number;
  readonly row: StringRow;
  readonly onAction: (action: RowAction, row: StringRow) => void;
  readonly onClose: () => void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const items: { id: RowAction; label: string; keys?: string }[] = [
    { id: 'value', label: strings.table.menu.copyValue, keys: keysText('copy') },
    { id: 'name', label: strings.table.menu.copyName, keys: keysText('stringsCopyName') },
    { id: 'reference', label: strings.table.menu.copyReference(resourceName(row)) },
    { id: 'usages', label: strings.table.menu.findUsages, keys: keysText('usages') },
    { id: 'show', label: strings.table.menu.show, keys: keysOf('openRow').join('+') },
  ];
  return (
    <>
      <div ref={anchor} className={cx(menuStyles.anchor)} style={{ left: x, top: y }} />
      <Popover
        triggerRef={anchor}
        isOpen
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        placement="bottom start"
        offset={2}
        className={cx(menuStyles.popover)}
      >
        <Menu
          aria-label={strings.table.menu.label}
          autoFocus="first"
          disabledKeys={row.field ? [] : ['usages']}
          className={cx(menuStyles.menu)}
          onAction={(key) => {
            onAction(key as RowAction, row);
          }}
        >
          {items.map((item) => (
            <MenuItem
              key={item.id}
              id={item.id}
              textValue={item.label}
              className={cx(menuStyles.item)}
            >
              <Text slot="label">{item.label}</Text>
              {item.keys && <Keyboard className={cx(menuStyles.keys)}>{item.keys}</Keyboard>}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </>
  );
}
