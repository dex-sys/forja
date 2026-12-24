import { Check, ChevronRight, Dot } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKey, type RefObject } from 'react';
import {
  Button,
  Keyboard,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Popover,
  Separator,
  SubmenuTrigger,
  Text,
} from 'react-aria-components';
import type { RecentFile } from '@shared/project';
import type { WindowState } from '@shared/window';
import menuStyles from '../code/CodeMenu.module.css';
import { overlayOpen } from '../shortcuts/overlay';
import { keysText, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { OddName } from '../ui/OddName';
import { altKey } from './alt-key';
import { fieldCommands } from './field-commands';
import styles from './MenuBar.module.css';
import {
  disabledIn,
  menuByLetter,
  MENUS,
  neighbourMenu,
  type CommandId,
  type MenuCommand,
  type MenuEntry,
  type MenuId,
  type MenuSpec,
} from './menus';

/** What can be done now, by the same functions as the keys, and the view on show. */
export interface MenuBarState {
  run: Partial<Record<CommandId, (() => unknown) | undefined>>;
  view: 'java' | 'smali' | null;
  /** Items that read otherwise as things are now. */
  labels?: Partial<Record<CommandId, string>>;
}

interface MenuBarProps {
  /** Asked when a menu opens, and again when an item is chosen. Stable. */
  readonly read: () => MenuBarState;
  readonly recents: readonly RecentFile[] | null;
  /** Puts the focus back where it was (useAreaKeys). Stable. */
  readonly onGiveBack: (el: HTMLElement | null, still: () => boolean) => void;
  /** What had the focus before the bar. */
  readonly fromRef: RefObject<HTMLElement | null>;
}

/** Whether `el` is part of the bar: its titles or one of its menus. */
const inMenuBar = (el: unknown) => el instanceof Element && el.closest('[data-menubar]') !== null;

const titleOf = (id: MenuId) =>
  document.querySelector<HTMLElement>(`[role=menubar] [data-menu="${id}"]`);

/**
 * The menu bar (S2-23): File, Edit, View, Go, Tabs and Help, with every action of the app. One Tab
 * stop; Alt alone or F10 go to it and leave it. The menus take the focus, so what had it is kept
 * (inside the editor's shadow root too): an action applies to it, and closing gives it back.
 */
export function MenuBar({ read, recents, onGiveBack, fromRef }: MenuBarProps) {
  const [open, setOpen] = useState<{ readonly id: MenuId; readonly first: boolean }>();
  // The title Tab lands on.
  const [current, setCurrent] = useState<MenuId>('file');
  // What was worked out as the menu opened.
  const [state, setState] = useState<MenuBarState>({ run: {}, view: null });
  const [win, setWin] = useState<WindowState | null>(null);
  /** The focus is about to go back to `fromRef`. */
  const leaving = useRef(false);
  const openRef = useRef(open);
  useLayoutEffect(() => {
    openRef.current = open;
  });

  /**
   * The focus back to `to`, unless a menu has opened by the time it is given: that one would lose
   * it, and close. It goes back when that one closes, so it is not forgotten until then.
   */
  const giveBack = (to: HTMLElement) => {
    onGiveBack(to, () => {
      if (openRef.current) {
        fromRef.current ??= to;
        return false;
      }
      if (fromRef.current === to) fromRef.current = null;
      return true;
    });
  };

  /** The screen's commands, as they apply to what had the focus. */
  const stateFor = (origin: HTMLElement | null): MenuBarState => {
    const screen = read();
    return { ...screen, run: { ...screen.run, ...fieldCommands(origin) } };
  };

  const show = (id: MenuId, first: boolean) => {
    setCurrent(id);
    // A click can open the menu before the focus has come to the bar.
    const at = deepActiveElement();
    setState(stateFor(at && !inMenuBar(at) ? at : fromRef.current));
    void window.forja.window.state().then(setWin);
    setOpen({ id, first });
  };

  const focusTitle = (id: MenuId) => {
    setCurrent(id);
    titleOf(id)?.focus();
  };

  /** Out of the bar: the focus goes back to what had it, or nowhere if nothing did. */
  const leave = () => {
    setOpen(undefined);
    const known = fromRef.current;
    leaving.current = true;
    // Two frames: a menu going away takes a focus of its own on the first.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        leaving.current = false;
        // Another menu was opened meanwhile: the focus goes back when that one closes.
        if (openRef.current) return;
        // Told only now, if the bar was gone to as a dialog closed.
        const to = known ?? fromRef.current;
        const at = document.activeElement;
        // A click elsewhere put it somewhere on purpose.
        const elsewhere = at && at !== document.body && !inMenuBar(at);
        if (!elsewhere && to?.isConnected) {
          giveBack(to);
          return;
        }
        if (fromRef.current === to) fromRef.current = null;
        if (!elsewhere && at instanceof HTMLElement) at.blur();
      });
    });
  };

  /** A menu closed by itself (Esc, or the focus going): the focus stays on its title. */
  const closed = (id: MenuId) => {
    if (openRef.current?.id !== id) return;
    openRef.current = undefined;
    setOpen(undefined);
    // At once, for the key that follows; and again if the menu going took the focus with it.
    if (inMenuBar(document.activeElement)) focusTitle(id);
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!openRef.current && (!at || at === document.body)) focusTitle(id);
    });
  };

  const run = (command: CommandId | (() => unknown)) => {
    setOpen(undefined);
    const to = fromRef.current;
    fromRef.current = null;
    // Once the menu has gone (the shortcuts' guard) and the focus is where it was, so the action
    // finds what a key press would; one that moves the focus then wins.
    requestAnimationFrame(() => {
      const at = deepActiveElement();
      // Unless it is already somewhere else, on purpose: a field clicked right after.
      if (to?.isConnected && (!at || inMenuBar(at))) giveBack(to);
      requestAnimationFrame(() => {
        // Nothing had it: the menu going away may have put it on the title meanwhile.
        if (!to?.isConnected && inMenuBar(document.activeElement)) deepActiveElement()?.blur();
        if (typeof command === 'function') command();
        else stateFor(to).run[command]?.();
      });
    });
  };

  // What had the focus before it came to the bar, however it came: seen as it leaves, which is
  // the one moment that shows what is inside a shadow root.
  useEffect(() => {
    const onFocusOut = (e: FocusEvent) => {
      const left = e.composedPath()[0];
      if (inMenuBar(e.relatedTarget) && left instanceof HTMLElement && !inMenuBar(left)) {
        fromRef.current = left;
      }
    };
    window.addEventListener('focusout', onFocusOut, true);
    return () => {
      window.removeEventListener('focusout', onFocusOut, true);
    };
  }, [fromRef]);

  // Alt alone and F10 go to the bar, and leave it. A press outside closes its menu.
  const toggleRef = useRef<() => void>(() => undefined);
  const leaveRef = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    leaveRef.current = leave;
    toggleRef.current = () => {
      if (openRef.current || inMenuBar(document.activeElement)) leave();
      // A dialog or another menu keeps the keys.
      else if (!overlayOpen()) {
        fromRef.current = deepActiveElement();
        focusTitle('file');
      }
    };
  });
  useEffect(() => {
    let armed = false;
    const alt = (e: Parameters<typeof altKey>[1]) => {
      const next = altKey(armed, e);
      armed = next.armed;
      if (next.fire) toggleRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      alt(e as KeyboardEvent & { type: 'keydown' | 'keyup' });
      if (e.type === 'keydown' && matches(e, 'menuBar')) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) toggleRef.current();
      }
    };
    const other = () => {
      alt({ type: 'other' });
    };
    const onPointer = (e: PointerEvent) => {
      other();
      const shown = openRef.current;
      const title = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-menu]') : null;
      if (shown && title?.dataset.menu === shown.id) {
        // A second press on the open title closes it and leaves; React Aria must not see it, or
        // its own toggle would open it again after the focus closed it.
        e.preventDefault();
        e.stopPropagation();
        leaveRef.current();
      } else if (shown && !inMenuBar(e.target)) {
        // A press on what takes no focus would leave the menu open.
        leaveRef.current();
      } else if (!shown && !leaving.current && !deepActiveElement()) {
        // Coming to the bar from nowhere: what was kept is stale.
        fromRef.current = null;
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('wheel', other, { capture: true, passive: true });
    window.addEventListener('blur', other);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('wheel', other, true);
      window.removeEventListener('blur', other);
    };
  }, [fromRef]);

  // The bar's own keys: on its titles, and ← → and Tab from inside a menu.
  const onKeyDown = (e: ReactKey<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement;
    const title = target.dataset.menu as MenuId | undefined;
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (title) {
      let to: MenuId | null = null;
      if (by !== 0) to = neighbourMenu(title, by);
      else if (e.key === 'Home') to = 'file';
      else if (e.key === 'End') to = 'help';
      else if (e.key.length === 1) to = menuByLetter(e.key, title);
      if (to) {
        e.preventDefault();
        if (open) show(to, true);
        else focusTitle(to);
      } else if (e.key === 'Escape') {
        // It closes the menu or leaves the bar, and nothing else: the window's listeners (the
        // opening's cancel) must not see it. Its repeats never get here (ui/held-escape.ts).
        e.preventDefault();
        e.stopPropagation();
        if (open) closed(open.id);
        else leave();
      } else if (e.key === 'Tab') setOpen(undefined);
    } else if (open) {
      // → on the item that has a submenu opens it (React Aria's).
      if (by === 1 && target.getAttribute('aria-haspopup')) return;
      // ← in a submenu closes it (React Aria's too).
      if (by === -1 && target.closest('[data-trigger=SubmenuTrigger]')) return;
      if (by !== 0) {
        e.preventDefault();
        e.stopPropagation();
        show(neighbourMenu(open.id, by), true);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        leave();
      }
    }
  };

  return (
    <div
      role="menubar"
      aria-label={strings.menu.label}
      className={cx(styles.bar)}
      data-area="menu"
      data-menubar
      onKeyDownCapture={onKeyDown}
    >
      {MENUS.map((menu) => (
        <MenuTrigger
          key={menu.id}
          isOpen={open?.id === menu.id}
          onOpenChange={(isOpen) => {
            if (isOpen) show(menu.id, false);
            else closed(menu.id);
          }}
        >
          <Button
            className={cx(styles.title)}
            render={(props) => (
              <button
                {...props}
                role="menuitem"
                data-menu={menu.id}
                tabIndex={current === menu.id ? 0 : -1}
              />
            )}
            onFocus={() => {
              setCurrent(menu.id);
            }}
            onHoverStart={() => {
              // With one open, the pointer over another opens it.
              if (openRef.current && openRef.current.id !== menu.id) show(menu.id, false);
            }}
          >
            {strings.menu[menu.id]}
          </Button>
          <Popover
            isNonModal
            placement="bottom start"
            offset={8}
            className={cx(menuStyles.popover, styles.popover)}
            data-menubar
          >
            <BarMenu
              menu={menu}
              state={state}
              win={win}
              recents={recents}
              autoFocus={open?.first === true}
              onRun={run}
            />
          </Popover>
        </MenuTrigger>
      ))}
    </div>
  );
}

interface BarMenuProps {
  readonly menu: MenuSpec;
  readonly state: MenuBarState;
  readonly win: WindowState | null;
  readonly recents: readonly RecentFile[] | null;
  readonly autoFocus: boolean;
  readonly onRun: (command: CommandId | (() => unknown)) => void;
}

/** One menu: every item always listed, what cannot be done now disabled. */
function BarMenu({ menu, state, win, recents, autoFocus, onRun }: BarMenuProps) {
  const can = (id: CommandId) => {
    if (id === 'zoomIn') return win?.canZoomIn !== false;
    if (id === 'zoomOut') return win?.canZoomOut !== false;
    return state.run[id] !== undefined;
  };
  const marked = menu.entries.some((e) => typeof e === 'object' && e.mark);
  const checked = (id: CommandId) =>
    id === 'fullScreen' ? win?.fullScreen === true : state.view === id;
  const disabled = new Set(disabledIn(menu, can));
  const render = (entry: MenuEntry, i: number) => {
    if (entry === 'separator') return <Separator key={i} className={cx(menuStyles.separator)} />;
    if (entry === 'recent') return <RecentMenu key={entry} recents={recents} onRun={onRun} />;
    // Said on each item: a section with marks does not take the menu's disabled keys.
    const label = state.labels?.[entry.id] ?? strings.menu[entry.id];
    return (
      <Command key={entry.id} command={entry} label={label} isDisabled={disabled.has(entry.id)} />
    );
  };
  return (
    <Menu
      aria-label={strings.menu[menu.id]}
      className={cx(menuStyles.menu, marked && styles.marked)}
      // From the keyboard, on the first item; React Aria's own choice otherwise.
      {...(autoFocus && { autoFocus: 'first' as const })}
      escapeKeyBehavior="none"
      onAction={(key) => {
        onRun(key as CommandId);
      }}
    >
      {marked ? sections(menu.entries).map(renderSection) : menu.entries.map(render)}
    </Menu>
  );

  // A menu with marks: each run of radios or check boxes is a section that says which is on.
  function renderSection(group: Section, i: number) {
    if (!group.mark) return render(group.entries[0] ?? 'separator', i);
    return (
      <MenuSection
        key={i}
        aria-label={strings.menu[menu.id]}
        selectionMode={group.mark === 'radio' ? 'single' : 'multiple'}
        selectedKeys={group.entries.flatMap((e) =>
          typeof e === 'object' && checked(e.id) ? [e.id] : [],
        )}
      >
        {group.entries.map(render)}
      </MenuSection>
    );
  }
}

interface Section {
  readonly mark: MenuCommand['mark'];
  readonly entries: MenuEntry[];
}

/** The entries, with neighbours that carry the same kind of mark together. */
function sections(entries: readonly MenuEntry[]): Section[] {
  const out: Section[] = [];
  for (const entry of entries) {
    const mark = typeof entry === 'object' ? entry.mark : undefined;
    const last = out.at(-1);
    if (mark && last?.mark === mark) last.entries.push(entry);
    else out.push({ mark, entries: [entry] });
  }
  return out;
}

function Command({
  command,
  label,
  isDisabled,
}: {
  readonly command: MenuCommand;
  readonly label: string;
  readonly isDisabled: boolean;
}) {
  return (
    <MenuItem
      id={command.id}
      textValue={label}
      isDisabled={isDisabled}
      className={cx(menuStyles.item)}
    >
      {({ isSelected }) => (
        <>
          {isSelected && (
            <span className={cx(styles.mark)} aria-hidden="true">
              {command.mark === 'radio' ? (
                <Dot {...iconProps} strokeWidth={6} />
              ) : (
                <Check {...iconProps} size={14} />
              )}
            </span>
          )}
          <Text slot="label">{label}</Text>
          {command.shortcut && (
            <Keyboard className={cx(menuStyles.keys)}>{keysText(command.shortcut)}</Keyboard>
          )}
        </>
      )}
    </MenuItem>
  );
}

/** Open recent: the welcome screen's list. */
function RecentMenu({
  recents,
  onRun,
}: {
  readonly recents: readonly RecentFile[] | null;
  readonly onRun: (command: () => unknown) => void;
}) {
  const files = recents ?? [];
  return (
    <SubmenuTrigger>
      <MenuItem id="openRecent" textValue={strings.menu.openRecent} className={cx(menuStyles.item)}>
        <Text slot="label">{strings.menu.openRecent}</Text>
        <ChevronRight {...iconProps} size={14} />
      </MenuItem>
      <Popover
        isNonModal
        offset={2}
        className={cx(menuStyles.popover, styles.popover, styles.recent)}
        data-menubar
      >
        <Menu
          aria-label={strings.menu.openRecent}
          className={cx(menuStyles.menu)}
          disabledKeys={files.length === 0 ? ['none'] : files.filter((f) => f.missing).map((f) => f.path)}
          escapeKeyBehavior="none"
          onAction={(path) => {
            onRun(() => window.forja.project.openRecent(String(path)));
          }}
        >
          {files.length === 0 ? (
            <MenuItem id="none" textValue={strings.menu.noRecent} className={cx(menuStyles.item)}>
              <Text slot="label">{strings.menu.noRecent}</Text>
            </MenuItem>
          ) : (
            files.map((file) => (
              <MenuItem
                key={file.path}
                id={file.path}
                textValue={file.name}
                className={cx(menuStyles.item)}
              >
                <Text slot="label" className={cx('ident', styles.name)}>
                  <OddName text={file.name} />
                </Text>
                <Text slot="description" className={cx(menuStyles.keys, styles.folder)}>
                  {file.missing ? strings.menu.missing : file.folder}
                </Text>
              </MenuItem>
            ))
          )}
        </Menu>
      </Popover>
    </SubmenuTrigger>
  );
}
