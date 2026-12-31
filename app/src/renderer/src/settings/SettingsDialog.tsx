import { Minus, Plus, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import {
  Button as AriaButton,
  Dialog,
  Group,
  Heading,
  Input,
  Modal,
  ModalOverlay,
  NumberField,
} from 'react-aria-components';
import { COMMENTS_LEVELS, type JadxOptions } from '@shared/protocol';
import {
  CODE_SIZE,
  LINE_SPACING,
  type CodeSettings,
  type LineSpacing,
  type Settings,
  type SettingsView,
} from '@shared/settings';
import { overlayOpen } from '../shortcuts/overlay';
import { matches } from '../shortcuts/shortcuts';
import { formatBytes } from '../format';
import { strings } from '../strings';
import { applyCodeText } from '../ui/code-text';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { deepActiveElement } from '../ui/focus';
import { NamedIn } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { Switch } from '../ui/Switch';
import styles from './SettingsDialog.module.css';

const s = strings.settings;
const SPACINGS = (Object.keys(LINE_SPACING) as LineSpacing[]).map((id) => ({
  id,
  label: s.spacings[id],
}));
const LEVELS = COMMENTS_LEVELS.map((id) => ({ id, label: s.commentsLevels[id] }));
const SAMPLE = ['if (count != 0 && ready) {', '    list.forEach(x -> send(x));', '}'].join('\n');
const AUTOMATIC = 'auto';

/** `3.8` for 3891 MB, `4` for 4096. */
const inGb = (mb: number): string => String(Math.round((mb / 1024) * 10) / 10);

export interface SettingsDialogHandle {
  open(): void;
}

function Row({
  label,
  hint,
  hintId,
  children,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly hintId?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={cx(styles.row)}>
      {/* The control has its own name: this one is for the eye. */}
      <span className={cx(styles.label)} aria-hidden="true">
        {label}
      </span>
      <div className={cx(styles.control)}>
        {children}
        {hint !== undefined && (
          <p id={hintId} className={cx(styles.hint)}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/** The keyboard starts on the first setting: once it is in the page. */
function focusFirst(input: HTMLInputElement | null): void {
  input?.focus();
}

function SettingsForm({
  view,
  onChange,
  onClear,
}: {
  readonly view: SettingsView;
  readonly onChange: (settings: Settings) => void;
  readonly onClear: () => void;
}) {
  const { settings } = view;
  const ligaturesHint = useId();
  const deobfuscationHint = useId();
  const inconsistentHint = useId();
  const searchedHint = useId();
  const code = (change: Partial<CodeSettings>) => {
    onChange({ ...settings, code: { ...settings.code, ...change } });
  };
  const jadx = (change: Partial<JadxOptions>) => {
    onChange({ ...settings, jadx: { ...settings.jadx, ...change } });
  };
  // A file with no code yet is a few bytes.
  const hasSearched = view.searched.bytes >= 1000;
  // One from a file of a larger computer is not offered here, and not used.
  const memory =
    settings.memoryGb !== null && view.memoryGb.includes(settings.memoryGb)
      ? String(settings.memoryGb)
      : AUTOMATIC;
  return (
    <div className={cx(styles.body)}>
      <section aria-label={s.code}>
        <h3 className={cx(styles.subhead)}>{s.code}</h3>
        <Row label={s.size}>
          <NumberField
            aria-label={s.size}
            value={settings.code.size}
            minValue={CODE_SIZE.min}
            maxValue={CODE_SIZE.max}
            step={1}
            isWheelDisabled
            // An emptied field is not a size: what there was stays.
            onChange={(size) => {
              if (Number.isInteger(size)) code({ size });
            }}
          >
            <Group className={cx(styles.number)}>
              <AriaButton slot="decrement" aria-label={s.smaller} className={cx(styles.step)}>
                <Minus {...iconProps} size={14} />
              </AriaButton>
              <Input ref={focusFirst} className={cx(styles.input)} />
              <AriaButton slot="increment" aria-label={s.larger} className={cx(styles.step)}>
                <Plus {...iconProps} size={14} />
              </AriaButton>
            </Group>
          </NumberField>
        </Row>
        <Row label={s.spacing}>
          <Segmented
            label={s.spacing}
            options={SPACINGS}
            selected={settings.code.spacing}
            onChange={(spacing) => {
              code({ spacing });
            }}
          />
        </Row>
        <Row label={s.ligatures} hint={s.ligaturesHint} hintId={ligaturesHint}>
          <Switch
            label={s.ligatures}
            describedBy={ligaturesHint}
            isSelected={settings.code.ligatures}
            onChange={(ligatures) => {
              code({ ligatures });
            }}
          />
        </Row>
        <figure className={cx(styles.sample)} aria-label={s.sample}>
          <pre>{SAMPLE}</pre>
        </figure>
      </section>
      <section aria-label={s.jadx}>
        <h3 className={cx(styles.subhead)}>{s.jadx}</h3>
        <Row label={s.deobfuscation} hint={s.deobfuscationHint} hintId={deobfuscationHint}>
          <Switch
            label={s.deobfuscation}
            describedBy={deobfuscationHint}
            isSelected={settings.jadx.deobfuscation}
            onChange={(deobfuscation) => {
              jadx({ deobfuscation });
            }}
          />
        </Row>
        <Row label={s.comments} hint={s.commentsHint}>
          <Segmented
            label={s.comments}
            options={LEVELS}
            selected={settings.jadx.commentsLevel}
            onChange={(commentsLevel) => {
              jadx({ commentsLevel });
            }}
          />
        </Row>
        <Row label={s.inconsistent} hint={s.inconsistentHint} hintId={inconsistentHint}>
          <Switch
            label={s.inconsistent}
            describedBy={inconsistentHint}
            isSelected={settings.jadx.showInconsistentCode}
            onChange={(showInconsistentCode) => {
              jadx({ showInconsistentCode });
            }}
          />
        </Row>
      </section>
      <section aria-label={s.engine}>
        <h3 className={cx(styles.subhead)}>{s.engine}</h3>
        <Row label={s.memory} hint={s.memoryHint}>
          <Segmented
            label={s.memory}
            options={[
              { id: AUTOMATIC, label: s.automatic(inGb(view.automaticMb)) },
              ...view.memoryGb.map((gb) => ({ id: String(gb), label: s.gb(gb) })),
            ]}
            selected={memory}
            onChange={(id) => {
              onChange({ ...settings, memoryGb: id === AUTOMATIC ? null : Number(id) });
            }}
          />
        </Row>
      </section>
      <section aria-label={s.search}>
        <h3 className={cx(styles.subhead)}>{s.search}</h3>
        <Row
          label={s.keepSearched}
          hint={s.keepSearchedHint(view.searched.folder)}
          hintId={searchedHint}
        >
          <Switch
            label={s.keepSearched}
            describedBy={searchedHint}
            isSelected={settings.keepSearched}
            onChange={(keepSearched) => {
              onChange({ ...settings, keepSearched });
            }}
          />
        </Row>
        <Row label={s.onDisk}>
          <div className={cx(styles.disk)}>
            <span role="status" aria-label={s.onDisk}>
              {hasSearched ? formatBytes(view.searched.bytes) : s.nothingOnDisk}
            </span>
            {/* Never disabled: the keyboard is on it as the last of it goes. */}
            <Button aria-label={s.clearSearchedLabel} onPress={onClear}>
              {s.clearSearched}
            </Button>
          </div>
          {view.searched.problem !== null && (
            <p className={cx(styles.hint, styles.problem)}>{s.notCleared(view.searched.problem)}</p>
          )}
        </Row>
      </section>
    </div>
  );
}

/**
 * Settings (S3-07, RF-51): Ctrl+, and the File menu, on every screen. Each change is used and saved
 * at once: there is nothing to accept. Esc, a press outside or the × close it.
 */
export function SettingsDialog({
  onGiveBack,
  ref,
}: {
  /** Puts the focus back where it was (useAreaKeys). Stable. */
  readonly onGiveBack: (el: HTMLElement | null) => void;
  readonly ref?: Ref<SettingsDialogHandle>;
}) {
  const [view, setView] = useState<SettingsView | null>(null);
  const from = useRef<HTMLElement | null>(null);
  /** The latest change: the answer to one before it is not shown. */
  const turn = useRef(0);
  const [handlers] = useState(() => ({
    open: () => {
      const mine = ++turn.current;
      void window.forja.settings.get().then(
        (now) => {
          if (mine !== turn.current || overlayOpen()) return;
          from.current = deepActiveElement();
          setView(now);
        },
        () => undefined,
      );
    },
  }));
  useImperativeHandle(ref, () => handlers, [handlers]);
  useEffect(() => {
    // On the way down, before the editor.
    const onKey = (e: KeyboardEvent) => {
      if (!matches(e, 'settings')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && !overlayOpen()) handlers.open();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [handlers]);
  // An APK that ends opening, with the options of when it began, under the dialog.
  const isOpen = view !== null;
  useEffect(() => {
    if (!isOpen) return;
    let before = '';
    return window.forja.project.onState(({ kind }) => {
      // While it opens it says how far it is many times over.
      if (kind === 'opening' && before === kind) return;
      before = kind;
      const mine = turn.current;
      void window.forja.settings.get().then(
        (now) => {
          if (mine === turn.current) setView(now);
        },
        () => undefined,
      );
    });
  }, [isOpen]);
  const close = () => {
    // A size being typed is taken as the field loses the focus, which going with the page is not.
    const typing = deepActiveElement();
    if (typing instanceof HTMLInputElement) typing.blur();
    turn.current++;
    setView(null);
    onGiveBack(from.current);
    from.current = null;
  };
  const reopen = () => {
    close();
    void window.forja.project.reopen();
  };
  const clear = () => {
    const mine = ++turn.current;
    void window.forja.settings.clearSearched().then(
      (now) => {
        if (mine === turn.current) setView(now);
      },
      () => undefined,
    );
  };
  const change = (settings: Settings) => {
    const mine = ++turn.current;
    setView((was) => was && { ...was, settings });
    applyCodeText(settings.code);
    void window.forja.settings.set(settings).then(
      (now) => {
        if (mine === turn.current) setView(now);
      },
      () => undefined,
    );
  };
  return (
    <ModalOverlay
      isOpen={view !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      isDismissable
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <Dialog className={cx(styles.dialog)}>
          <header className={cx(styles.head)}>
            <Heading slot="title" className={cx(styles.title)}>
              {s.title}
            </Heading>
            <AriaButton className={cx(styles.close)} aria-label={s.close} onPress={close}>
              <X {...iconProps} size={14} />
            </AriaButton>
          </header>
          {view && <SettingsForm view={view} onChange={change} onClear={clear} />}
          {view && (
            <footer className={cx(styles.foot)}>
              {/* Out of what scrolls: it answers a change made anywhere above. */}
              <div role="status" className={cx(styles.said)}>
                {view.problem !== null && (
                  <p className={cx(styles.problem)}>{s.notSaved(view.problem)}</p>
                )}
                {view.reopen === null ? (
                  <p>{s.whenOpened}</p>
                ) : (
                  <>
                    <p className={cx(styles.others)}>
                      <NamedIn sentence={s.others(view.reopen)} name={view.reopen} />
                    </p>
                    <p>{s.othersHint}</p>
                  </>
                )}
              </div>
              {view.reopen !== null && (
                <Button variant="primary" onPress={reopen}>
                  {s.reopen}
                </Button>
              )}
            </footer>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
