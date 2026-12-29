import { Search } from 'lucide-react';
import {
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ContextType,
  type Ref,
  type RefObject,
} from 'react';
import {
  Autocomplete,
  Dialog,
  Heading,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListStateContext,
  Modal,
  ModalOverlay,
  TextField,
} from 'react-aria-components';
import type { WindowState } from '@shared/window';
import box from '../code/GoToSymbol.module.css';
import { overlayOpen } from '../shortcuts/overlay';
import { keysOf, keysText, matches, shortcut } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { Shortcut } from '../ui/Kbd';
import { useAnnounced } from '../ui/useAnnounced';
import styles from './CommandPalette.module.css';
import { stateFor } from './commands';
import type { MenuBarState } from './MenuBar';
import type { CommandId } from './menus';
import { paletteRows, type PaletteRow } from './palette-rows';

type ListState = ContextType<typeof ListStateContext>;

/**
 * The row a page away from the chosen one, `from`: as far as what scrolls is high, and at the end the last
 * (or first) that can be chosen. The list would measure itself, but it is the box around it that
 * scrolls, so it took the whole of it for a page (#168).
 */
function pageAway(scroll: HTMLElement, by: -1 | 1, from: string | undefined): string | null {
  const rows = [...scroll.querySelectorAll<HTMLElement>('[role=option]:not([aria-disabled=true])')];
  const at = rows.findIndex((el) => el.dataset.key === from);
  const chosen = rows[at];
  if (!chosen) return null;
  let to = chosen;
  for (let i = at + by; i >= 0 && i < rows.length; i += by) {
    const row = rows[i];
    if (!row) break;
    if (to !== chosen && Math.abs(row.offsetTop - chosen.offsetTop) + row.offsetHeight > scroll.clientHeight) break;
    to = row;
  }
  return to.dataset.key ?? null;
}

/** Hands out the state of the list, which only what is drawn inside a row is given. */
function StateOf({ stateRef }: { readonly stateRef: RefObject<ListState> }) {
  const state = useContext(ListStateContext);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  return null;
}

function Row({
  row,
  stateRef,
}: {
  readonly row: PaletteRow;
  readonly stateRef: RefObject<ListState>;
}) {
  const name = `${row.label}, ${row.menu}`;
  return (
    <ListBoxItem
      id={row.id}
      textValue={name}
      aria-label={name}
      isDisabled={!row.enabled}
      className={cx(box.item, styles.item)}
    >
      <StateOf stateRef={stateRef} />
      <span className={cx(styles.name)}>{row.label}</span>
      <span className={cx(styles.menu)}>{row.menu}</span>
      <span className={cx(styles.where)}>{row.where}</span>
      {row.keys.length > 0 && <Shortcut keys={row.keys} />}
    </ListBoxItem>
  );
}

/** The box itself, mounted while open: it starts empty each time. */
function Palette({
  state,
  onRun,
}: {
  /** As it was when the box opened. */
  readonly state: MenuBarState;
  readonly onRun: (id: CommandId) => void;
}) {
  const [query, setQuery] = useState('');
  const [win, setWin] = useState<WindowState | null>(null);
  useEffect(() => {
    void window.forja.window.state().then(setWin);
  }, []);
  const rows = paletteRows(state, win, query);
  const list = useRef<ListState>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const typed = query.trim();
  // Without a project there is nothing to go to.
  const none =
    state.run.goTo === undefined
      ? strings.palette.none(typed)
      : `${strings.palette.none(typed)} ${strings.palette.noneGoTo(keysText('goTo'))}`;
  const announced = useAnnounced(
    typed === '' ? '' : rows.length === 0 ? none : strings.palette.count(rows.length),
  );
  return (
    <Dialog className={cx(box.dialog)} aria-label={strings.palette.title}>
      <Heading slot="title" className="visually-hidden">
        {strings.palette.title}
      </Heading>
      <Autocomplete inputValue={query} onInputChange={setQuery}>
        {/* After Backspace or a paste no row is chosen: Enter runs the first that can. */}
        <div
          onKeyDownCapture={(e) => {
            const page = e.key === 'PageDown' ? 1 : e.key === 'PageUp' ? -1 : null;
            // Not the row marked: ← and → in the field take the mark off, and the list goes on from it.
            const at = list.current?.selectionManager.focusedKey;
            const to = page && scroll.current && pageAway(scroll.current, page, at?.toString());
            if (to) {
              e.preventDefault();
              e.stopPropagation();
              const chosen = list.current?.selectionManager;
              chosen?.setFocused(true);
              chosen?.setFocusedKey(to);
              return;
            }
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || typed === '') return;
            const dialog = e.currentTarget.closest('[role=dialog]');
            if (dialog?.querySelector('[role=option][data-focused]')) return;
            const first = rows.find((row) => row.enabled);
            if (!first) return;
            e.preventDefault();
            e.stopPropagation();
            onRun(first.id);
          }}
        >
          <TextField className={cx(box.field)} autoFocus>
            <Label className="visually-hidden">{strings.palette.inputLabel}</Label>
            <Search {...iconProps} className={cx(box.icon)} />
            <Input
              className={cx(box.input, styles.input)}
              placeholder={strings.palette.placeholder}
              spellCheck={false}
            />
          </TextField>
        </div>
        {/* A long list scrolls, so the keyboard reaches what scrolls (axe). A wrapper: with a tab
            stop of its own the list would lose the virtual focus. */}
        <div
          ref={scroll}
          className={cx(styles.scroll)}
          tabIndex={rows.length === 0 ? -1 : 0}
          role="group"
          aria-label={strings.palette.listLabel}
          // A press on its scrollbar leaves the caret in the field.
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <ListBox
            aria-label={strings.palette.listLabel}
            items={rows}
            className={cx(box.list, styles.list)}
            onAction={(id) => {
              onRun(id as CommandId);
            }}
          >
            {(row) => <Row row={row} stateRef={list} />}
          </ListBox>
        </div>
      </Autocomplete>
      {rows.length === 0 && <p className={cx(box.note)}>{none}</p>}
      <div className={cx(box.keys)}>
        <span aria-hidden="true">
          <Shortcut keys={shortcut('goToChoose').keys.flat()} /> {strings.goTo.choose}
        </span>
        <span aria-hidden="true">
          <Shortcut keys={keysOf('goToOpen')} /> {strings.palette.run}
        </span>
        <span aria-hidden="true">
          <Shortcut keys={keysOf('goToClose')} /> {strings.goTo.close}
        </span>
        <span className={cx(styles.other)}>
          {strings.palette.otherKeys} <Shortcut keys={keysOf('shortcuts')} />
        </span>
      </div>
      <p className="visually-hidden" role="status">
        {announced}
      </p>
    </Dialog>
  );
}

/** Opens the palette, from the menu. */
export interface CommandPaletteHandle {
  open(): void;
}

/**
 * The command palette (S2-06, RF-14): Ctrl+Shift+P from anywhere, with or without an APK. It holds
 * the menu bar's commands, and runs one as the menu does: on what had the focus, once it has it back.
 */
export function CommandPalette({
  read,
  onGiveBack,
  menuFromRef,
  ref,
}: {
  /** What can be done on the screen on show. Stable. */
  readonly read: () => MenuBarState;
  /** Puts the focus back where it was (useAreaKeys). Stable. */
  readonly onGiveBack: (el: HTMLElement | null) => void;
  /** What had the focus before the menu bar. */
  readonly menuFromRef: RefObject<HTMLElement | null>;
  readonly ref?: Ref<CommandPaletteHandle>;
}) {
  // What could be done as it opened; closed without it.
  const [state, setState] = useState<MenuBarState>();
  // Where the focus was when it opened.
  const from = useRef<HTMLElement | null>(null);
  const shown = useRef(false);
  const [handlers] = useState(() => {
    /** Closes it and gives the focus back to what had it, which is returned. */
    const close = () => {
      const to = from.current;
      shown.current = false;
      from.current = null;
      setState(undefined);
      onGiveBack(to);
      return to;
    };
    return {
      open: () => {
        if (shown.current || overlayOpen()) return;
        shown.current = true;
        const at = deepActiveElement();
        // On a title of the menu bar, what a command acts on is what the bar would go back to.
        if (at?.closest('[data-menubar]')) {
          from.current = menuFromRef.current;
          menuFromRef.current = null;
        } else from.current = at;
        setState(stateFor(read, from.current));
      },
      close,
      run: (id: CommandId) => {
        const to = close();
        // Once the box has gone (the dialogs' guard) and the focus is back, so the command finds
        // what a key press would. Asked again: what could be done may not be any more.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            stateFor(read, to).run[id]?.();
          });
        });
      },
    };
  });
  useImperativeHandle(ref, () => ({ open: handlers.open }), [handlers]);
  useEffect(() => {
    // On the way down, before the editor.
    const onKey = (e: KeyboardEvent) => {
      // The box names F1 and Ctrl+N: it gives way to the sheet, and to go to where there is one.
      const instead = !shown.current
        ? null
        : matches(e, 'shortcuts')
          ? 'shortcuts'
          : matches(e, 'goTo') && stateFor(read, from.current).run.goTo
            ? 'goTo'
            : null;
      if (instead) {
        e.preventDefault();
        // Immediate: the box is gone before the window's next listener, which would take the key as
        // its own, with the focus nowhere.
        e.stopImmediatePropagation();
        if (!e.repeat) handlers.run(instead);
        return;
      }
      if (!matches(e, 'palette')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (shown.current) handlers.close();
      else handlers.open();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [handlers, read]);
  return (
    <ModalOverlay
      isOpen={state !== undefined}
      onOpenChange={(open) => {
        if (!open) handlers.close();
      }}
      isDismissable
      className={cx(box.overlay)}
    >
      <Modal className={cx(box.modal)}>
        {state && <Palette state={state} onRun={handlers.run} />}
      </Modal>
    </ModalOverlay>
  );
}
