import { Search, X } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import {
  Button,
  Dialog,
  Heading,
  Input,
  Label,
  Modal,
  ModalOverlay,
  TextField,
} from 'react-aria-components';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { Shortcut } from '../ui/Kbd';
import { overlayOpen } from './overlay';
import { filterShortcuts, GROUPS, matches } from './shortcuts';
import styles from './ShortcutsSheet.module.css';

/** Typing pauses this long before the count is read out. */
const ANNOUNCE_MS = 600;
/** How far an arrow moves the list from the filter. */
const LINE_PX = 48;

/** The list and its filter, mounted while open: it starts unfiltered each time. */
function Sheet({ onClose }: { readonly onClose: () => void }) {
  const [query, setQuery] = useState('');
  const found = filterShortcuts(query);
  const list = useRef<HTMLDivElement>(null);
  const [announced, setAnnounced] = useState('');
  const spoken =
    query.trim() === ''
      ? ''
      : found.length === 0
        ? `${strings.shortcuts.none(query.trim())} ${strings.shortcuts.noneHint}`
        : strings.shortcuts.count(found.length);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAnnounced(spoken);
    }, ANNOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [spoken]);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);

  // The arrows scroll the list while the caret stays in the filter.
  const onKeyDown = (e: KeyboardEvent) => {
    const el = list.current;
    if (!el || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const page = el.clientHeight - LINE_PX;
    const by = { ArrowUp: -LINE_PX, ArrowDown: LINE_PX, PageUp: -page, PageDown: page }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    el.scrollBy({ top: by });
  };

  return (
    <Dialog className={cx(styles.dialog)}>
      <header className={cx(styles.head)}>
        <Heading slot="title" className={cx(styles.title)}>
          {strings.shortcuts.title}
        </Heading>
        <Button className={cx(styles.close)} aria-label={strings.shortcuts.close} onPress={onClose}>
          <X {...iconProps} size={14} />
        </Button>
      </header>
      {/* On a wrapper: React Aria's own onKeyDown would keep Esc from closing the dialog. */}
      <div onKeyDown={onKeyDown}>
        <TextField className={cx(styles.field)} value={query} onChange={setQuery} autoFocus>
          <Label className="visually-hidden">{strings.shortcuts.filter}</Label>
          <Search {...iconProps} className={cx(styles.icon)} />
          <Input
            className={cx(styles.input)}
            placeholder={strings.shortcuts.placeholder}
            spellCheck={false}
            autoComplete="off"
          />
        </TextField>
      </div>
      {/* It may not fit: whoever is not in the filter scrolls it too. */}
      <div
        ref={list}
        className={cx(styles.scroll)}
        tabIndex={0}
        role="region"
        aria-label={strings.shortcuts.title}
      >
        {found.length === 0 ? (
          <div className={cx(styles.empty)}>
            <p className={cx(styles.emptyTitle)}>{strings.shortcuts.none(query.trim())}</p>
            <p>{strings.shortcuts.noneHint}</p>
          </div>
        ) : (
          <div className={cx(styles.columns)}>
            {GROUPS.map((group) => {
              const rows = found.filter((s) => s.group === group);
              if (rows.length === 0) return null;
              return (
                <section key={group} className={cx(styles.group)}>
                  <h3 className={cx(styles.groupName)}>{strings.shortcuts.groups[group]}</h3>
                  <ul className={cx(styles.rows)}>
                    {rows.map((s) => (
                      <li key={s.id} className={cx(styles.row)} data-shortcut={s.id}>
                        <span className={cx(styles.action)}>
                          {s.label}
                          {s.where && <span className={cx(styles.where)}> {s.where}</span>}
                        </span>
                        <span className={cx(styles.keys)}>
                          {s.keys.map((combo, i) => (
                            <span key={combo.join('+')} className={cx(styles.combo)}>
                              {i > 0 && (
                                <span className={cx(styles.or)}>{strings.shortcuts.or}</span>
                              )}
                              <Shortcut keys={combo} />
                            </span>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {announced}
      </p>
    </Dialog>
  );
}

/** Opens the sheet, from the status bar. */
export interface ShortcutsSheetHandle {
  open(): void;
}

/**
 * The keyboard shortcuts sheet (S2-12, RF-50): F1 or Ctrl+/ from anywhere, with or without an APK.
 * The same keys, Esc, a press outside or the × close it, and the focus goes back where it was.
 */
export function ShortcutsSheet({
  onGiveBack,
  ref,
}: {
  /** Puts the focus back where it was (useAreaKeys). Stable. */
  readonly onGiveBack: (el: HTMLElement | null) => void;
  readonly ref?: Ref<ShortcutsSheetHandle>;
}) {
  const [isOpen, setOpen] = useState(false);
  // Where the focus was when it opened.
  const from = useRef<HTMLElement | null>(null);
  const shown = useRef(false);
  const [handlers] = useState(() => ({
    open: () => {
      if (shown.current || overlayOpen()) return;
      shown.current = true;
      from.current = deepActiveElement();
      setOpen(true);
    },
    close: () => {
      shown.current = false;
      setOpen(false);
      onGiveBack(from.current);
      from.current = null;
    },
  }));
  useImperativeHandle(ref, () => ({ open: handlers.open }), [handlers]);
  useEffect(() => {
    // On the way down, before the editor: its own Ctrl+/ would toggle a comment.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!matches(e, 'shortcuts')) return;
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
  }, [handlers]);
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) handlers.close();
      }}
      isDismissable
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <Sheet onClose={handlers.close} />
      </Modal>
    </ModalOverlay>
  );
}
