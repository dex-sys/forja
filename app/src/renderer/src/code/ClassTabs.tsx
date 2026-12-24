import { Search, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  Keyboard,
  Menu,
  MenuItem,
  Popover,
  Separator,
  Tab,
  TabList,
  Tabs,
  Text,
} from 'react-aria-components';
import { SEARCH_TAB, type TabKeyId } from '../search/tab-order';
import { keysText } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { hasOdd, oddCodePoints } from '../ui/odd-chars';
import { OddName, OddTag } from '../ui/OddName';
import menuStyles from './CodeMenu.module.css';
import styles from './ClassTabs.module.css';
import { isCodeNode, twinHint, type TabNode } from './tabs';

/** A pointer that moves this far with the button down drags the tab. */
const DRAG_START_PX = 4;

export interface ClassTabItem {
  readonly id: number;
  /** What it shows: a graph (S3-16) is labelled as one. */
  readonly node: TabNode;
  readonly classId: string;
  readonly name: string;
  readonly fixed: boolean;
}

/** One object for good: React Aria keeps a tab as drawn until its item changes. */
const SEARCH_ITEM = { id: SEARCH_TAB } as const;

interface ClassTabsProps {
  readonly tabs: readonly ClassTabItem[];
  /** The tab in front. */
  readonly active: TabKeyId | null;
  /** Global search (S2-07) is open: its tab is pinned first. */
  readonly search: boolean;
  readonly onSelectSearch: () => void;
  readonly onCloseSearch: () => void;
  /** A tab chosen with the pointer, or with Enter or Space in the bar. */
  readonly onSelect: (id: number) => void;
  readonly onClose: (id: number) => void;
  readonly onCloseOthers: (id: number) => void;
  readonly onFix: (id: number) => void;
  /** Moves a tab to `index`, counted among the other tabs. */
  readonly onMove: (id: number, index: number) => void;
  /** The active tab's panel, a TabPanel. */
  readonly children: ReactNode;
  readonly className: string;
}

/** Where a dragged tab would land: how many of the others lie left of the pointer. */
function dropIndex(list: HTMLElement, id: number, x: number): number {
  let index = 0;
  for (const el of list.querySelectorAll<HTMLElement>('[role=tab]')) {
    // Search stays first: a class cannot be dropped in front of it.
    if (el.dataset.key === String(id) || el.dataset.key === SEARCH_TAB) continue;
    const r = el.getBoundingClientRect();
    if (r.left + r.width / 2 < x) index++;
  }
  return index;
}

/**
 * The bar of open classes (S2-01, RF-05), in a React Aria tab list: the arrows go along it, and
 * Enter or Space shows a tab (the selection does not follow the arrows, so going past a class
 * does not open it). The preview tab's name is in italic. A double click fixes a tab, the middle
 * button or its × closes it, and dragging it moves it. Its menu has the same actions, for the
 * keyboard (the context-menu key or Shift+F10).
 */
export function ClassTabs({
  tabs,
  active,
  search,
  onSelectSearch,
  onCloseSearch,
  onSelect,
  onClose,
  onCloseOthers,
  onFix,
  onMove,
  children,
  className,
}: ClassTabsProps) {
  const list = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ readonly id: TabKeyId; readonly x: number; readonly y: number }>();
  const menuFrom = useRef<HTMLElement | null>(null);
  const [drag, setDrag] = useState<{ readonly id: number; readonly index: number }>();
  const press = useRef<{ readonly id: number; readonly x: number; dragging: boolean } | null>(null);
  // React Aria keeps each tab as it was drawn until its item or `dependencies` change: the tabs
  // call the latest handlers through here, never the ones of the render that drew them.
  const latest = useRef({ onClose, onFix, onMove, onCloseSearch });
  useEffect(() => {
    latest.current = { onClose, onFix, onMove, onCloseSearch };
  });

  // The active tab comes into sight, however many there are: once it is drawn, which for a new
  // tab is a render later (React Aria builds its collection first).
  const inSight = useRef<TabKeyId | null>(null);
  useEffect(() => {
    if (active === inSight.current) return;
    const tab = list.current?.querySelector(`[role=tab][data-key="${String(active)}"]`);
    if (!tab) return;
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    inSight.current = active;
  });

  // Dragging: past DRAG_START_PX the tab dims and a bar marks where it would go. Esc, or the
  // pointer cancelled, leaves it where it was.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p || !list.current) return;
      if (!p.dragging && Math.abs(e.clientX - p.x) < DRAG_START_PX) return;
      p.dragging = true;
      const index = dropIndex(list.current, p.id, e.clientX);
      setDrag((d) => (d?.id === p.id && d.index === index ? d : { id: p.id, index }));
    };
    const stop = () => {
      press.current = null;
      setDrag(undefined);
    };
    const up = (e: PointerEvent) => {
      const p = press.current;
      stop();
      if (p?.dragging && list.current) {
        latest.current.onMove(p.id, dropIndex(list.current, p.id, e.clientX));
      }
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !press.current?.dragging) return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', escape, true);
    };
  }, []);

  // When the menu goes, the focus goes back to where it was; if that was a tab it closed, to the
  // active tab, unless the code on show took it meanwhile.
  const giveFocusBack = () => {
    const from = menuFrom.current;
    requestAnimationFrame(() => {
      if (from?.isConnected) from.focus({ preventScroll: true });
      else if (!deepActiveElement()) {
        list.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
      }
    });
  };

  const names = new Map<string, number>();
  // A graph is told apart by its label, and has no package to tell it apart by.
  for (const t of tabs) {
    if (isCodeNode(t.node)) names.set(t.name, (names.get(t.name) ?? 0) + 1);
  }
  // The names shared by two tabs: when they change, the tabs draw again (the package part).
  const twins = [...names].filter(([, n]) => n > 1).map(([name]) => name).sort().join('\n');

  const openMenu = (id: TabKeyId, e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    const tab = e.currentTarget.getBoundingClientRect();
    // The context-menu key or Shift+F10 have no pointer: the menu opens under the tab.
    const atPointer =
      e.clientX >= tab.left && e.clientX <= tab.right && e.clientY >= tab.top && e.clientY <= tab.bottom;
    menuFrom.current = deepActiveElement();
    setMenu({ id, x: atPointer ? e.clientX : tab.left, y: atPointer ? e.clientY : tab.bottom });
  };
  const menuTab = menu && tabs.find((t) => t.id === menu.id);
  const items: (ClassTabItem | typeof SEARCH_ITEM)[] = search ? [SEARCH_ITEM, ...tabs] : [...tabs];

  // React Aria renders the children of <Tabs> twice, once out of sight to build its collection:
  // the tabs' handlers and state live here, outside, so they are the ones on screen.
  return (
    <>
      <Tabs
        className={className}
        selectedKey={active ?? 'none'}
        keyboardActivation="manual"
        onSelectionChange={(key) => {
          if (typeof key === 'number') onSelect(key);
          else if (key === SEARCH_TAB) onSelectSearch();
        }}
      >
        <div
          className={cx(styles.bar)}
          data-empty={items.length === 0 || undefined}
          data-area={items.length > 0 ? 'tabs' : undefined}
        >
          <TabList
            ref={list}
            aria-label={strings.tabs.label}
            className={cx(styles.list)}
            items={items}
            dependencies={[drag, twins]}
          >
            {(tab) => {
              if (tab.id === SEARCH_TAB) {
                return (
                  <Tab
                    id={tab.id}
                    aria-label={strings.search.tab}
                    className={cx(styles.tab)}
                    onMouseDown={(e: ReactMouseEvent) => {
                      if (e.button === 1) e.preventDefault();
                    }}
                    onAuxClick={(e: ReactMouseEvent) => {
                      if (e.button !== 1) return;
                      e.preventDefault();
                      latest.current.onCloseSearch();
                    }}
                    onContextMenu={(e: ReactMouseEvent<HTMLElement>) => {
                      openMenu(tab.id, e);
                    }}
                  >
                    <Search {...iconProps} size={14} />
                    <span>{strings.search.tab}</span>
                    <CloseMark
                      onClose={() => {
                        latest.current.onCloseSearch();
                      }}
                    />
                  </Tab>
                );
              }
              const graph = !isCodeNode(tab.node);
              const twin = !graph && (names.get(tab.name) ?? 0) > 1;
              const dropBefore = drag !== undefined && drag.id !== tab.id && dropSlot(tabs, drag) === tab.id;
              return (
                <Tab
                  id={tab.id}
                  aria-label={spokenTab(tab)}
                  className={cx(styles.tab)}
                  data-preview={tab.fixed ? undefined : true}
                  data-dragging={drag?.id === tab.id || undefined}
                  data-drop-before={dropBefore || undefined}
                  onPointerDown={(e: ReactPointerEvent) => {
                    if (e.button === 0) press.current = { id: tab.id, x: e.clientX, dragging: false };
                  }}
                  onMouseDown={(e: ReactMouseEvent) => {
                    // The middle button would start the autoscroll.
                    if (e.button === 1) e.preventDefault();
                  }}
                  onAuxClick={(e: ReactMouseEvent) => {
                    if (e.button !== 1) return;
                    e.preventDefault();
                    latest.current.onClose(tab.id);
                  }}
                  onDoubleClick={() => {
                    latest.current.onFix(tab.id);
                  }}
                  onContextMenu={(e: ReactMouseEvent<HTMLElement>) => {
                    openMenu(tab.id, e);
                  }}
                >
                  {!isCodeNode(tab.node) && <span>{strings[tab.node.what].tab}</span>}
                  <span className={cx(styles.name, 'ident')}>
                    <OddName text={tab.name} />
                  </span>
                  <OddTag points={oddCodePoints(tab.name, twin ? twinHint(tab.classId) : undefined)} />
                  {twin && (
                    <span className={cx(styles.pkg, 'ident')}>
                      <OddName text={twinHint(tab.classId)} />
                    </span>
                  )}
                  <CloseMark
                    onClose={() => {
                      latest.current.onClose(tab.id);
                    }}
                  />
                </Tab>
              );
            }}
          </TabList>
          {drag && dropSlot(tabs, drag) === null && <span className={cx(styles.dropEnd)} aria-hidden />}
        </div>
        {children}
      </Tabs>
      {menu && (menuTab !== undefined || (menu.id === SEARCH_TAB && search)) && (
        <TabMenu
          x={menu.x}
          y={menu.y}
          // Search is always kept, and has no others: only Close.
          fixed={menuTab?.fixed ?? true}
          alone={menuTab === undefined || tabs.length < 2}
          onAction={(action) => {
            setMenu(undefined);
            giveFocusBack();
            if (!menuTab) onCloseSearch();
            else if (action === 'fix') onFix(menuTab.id);
            else if (action === 'close') onClose(menuTab.id);
            else onCloseOthers(menuTab.id);
          }}
          onClose={() => {
            setMenu(undefined);
            giveFocusBack();
          }}
        />
      )}
    </>
  );
}

/**
 * The panel of the front tab. It stays mounted as tabs change, and React Aria keeps the id it was
 * first drawn with, while the front tab points to `…-tabpanel-<its key>`: that id is made here
 * from the tab's own, which does follow.
 */
export function frontPanel(props: HTMLAttributes<HTMLDivElement>) {
  const tab = props['aria-labelledby'];
  return <div {...props} id={tab?.replace(/-tab-([^-]*)$/, '-tabpanel-$1') ?? props.id} />;
}

/** A tab's name for screen readers. */
function spokenTab(tab: ClassTabItem): string {
  const label = isCodeNode(tab.node) ? tab.name : strings[tab.node.what].spokenTab(tab.name);
  const name = tab.fixed ? label : strings.tabs.preview(label);
  return hasOdd(tab.name) ? strings.odd.named(name) : name;
}

/** The × of a tab: for the pointer only, the keyboard closes with Ctrl+W. */
function CloseMark({ onClose }: { readonly onClose: () => void }) {
  return (
    <span
      className={cx(styles.close)}
      aria-hidden
      title={strings.tabs.close(keysText('closeTab'))}
      // Not a press on the tab: it neither selects nor starts a drag.
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        // The focus stays where it was: the tab it would go to may be closing.
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <X {...iconProps} size={14} />
    </span>
  );
}

/** The tab a drop lands in front of; null for the end of the bar. */
function dropSlot(tabs: readonly ClassTabItem[], drag: { readonly id: number; readonly index: number }) {
  const others = tabs.filter((t) => t.id !== drag.id);
  return others[drag.index]?.id ?? null;
}

type TabAction = 'fix' | 'close' | 'others';

function TabMenu({
  x,
  y,
  fixed,
  alone,
  onAction,
  onClose,
}: {
  readonly x: number;
  readonly y: number;
  readonly fixed: boolean;
  readonly alone: boolean;
  readonly onAction: (action: TabAction) => void;
  readonly onClose: () => void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const disabled = [...(fixed ? ['fix'] : []), ...(alone ? ['others'] : [])];
  return (
    <>
      <div ref={anchor} className={cx(styles.anchor)} style={{ left: x, top: y }} />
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
          aria-label={strings.tabs.menu.label}
          autoFocus="first"
          disabledKeys={disabled}
          className={cx(menuStyles.menu)}
          onAction={(key) => {
            onAction(key as TabAction);
          }}
        >
          <MenuItem id="fix" textValue={strings.tabs.menu.keepOpen} className={cx(menuStyles.item)}>
            <Text slot="label">{strings.tabs.menu.keepOpen}</Text>
            <Keyboard className={cx(menuStyles.keys)}>{keysText('keepTab')}</Keyboard>
          </MenuItem>
          <Separator className={cx(menuStyles.separator)} />
          <MenuItem id="close" textValue={strings.tabs.menu.close} className={cx(menuStyles.item)}>
            <Text slot="label">{strings.tabs.menu.close}</Text>
            <Keyboard className={cx(menuStyles.keys)}>{keysText('closeTab')}</Keyboard>
          </MenuItem>
          <MenuItem id="others" textValue={strings.tabs.menu.closeOthers} className={cx(menuStyles.item)}>
            <Text slot="label">{strings.tabs.menu.closeOthers}</Text>
            <Keyboard className={cx(menuStyles.keys)}>{keysText('closeOthers')}</Keyboard>
          </MenuItem>
        </Menu>
      </Popover>
    </>
  );
}
