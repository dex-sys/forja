import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { nameProblem, type NameProblem } from '@shared/java-name';
import { ENGINE_STOPPED, type RenameAnswer } from '@shared/project';
import { MAX_RENAME_NAME, MAX_RENAMES, type AnnotationKind } from '@shared/protocol';
import { engineStopped } from '../engine/engine-life';
import { formatCount } from '../format';
import { ipcErrorMessage } from '../ipc';
import { keysText } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { plainText } from '../ui/odd-chars';
import { NamedIn, OddName } from '../ui/OddName';
import type { MarksStore } from '../marks/store';
import { isRenamed, originalName } from './original';
import styles from './RenameBox.module.css';

/** A renaming still going after this long says so. */
export const SLOW_RENAME_MS = 150;

/** What to rename, and where its name is on screen. */
export interface RenameRequest {
  readonly node: string;
  readonly name: string;
  readonly kind: AnnotationKind;
  readonly rect: { readonly left: number; readonly top: number; readonly bottom: number };
  /** Gives the focus back to where it was asked from. */
  readonly back: () => void;
}

export interface RenameBoxHandle {
  open(request: RenameRequest): void;
}

/** Why a rename was refused, as a sentence and the name in it, from the APK, if any. */
export function refusedText(answer: Extract<RenameAnswer, { refused: unknown }>): {
  readonly text: string;
  readonly name: string;
} {
  const say = strings.rename.refused;
  if (answer.refused === 'outsideTheApk') {
    const name = plainText(answer.detail ?? '');
    return { text: say.outsideTheApk(name), name };
  }
  if (answer.refused === 'full') {
    return { text: say.full(formatCount(MAX_RENAMES)), name: '' };
  }
  return { text: say[answer.refused], name: '' };
}

export function errorText(error: unknown): string {
  return engineStopped(error) ? ENGINE_STOPPED : ipcErrorMessage(error);
}

function problemText(problem: NameProblem, text: string): string {
  if (problem === 'reservedWord') return strings.rename.reservedWord(text);
  if (problem === 'tooLong') return strings.rename.tooLong(MAX_RENAME_NAME);
  return strings.rename.notAName;
}

/**
 * The box that renames a symbol (S3-01), at its name: Enter renames, Esc cancels, also a rename
 * that waits for a class being decompiled (#195). It goes when
 * the tab or the project in front does; a rename under way goes on and is said in the status bar.
 */
export function RenameBox({
  store,
  scope,
  onSay,
  ref,
}: {
  readonly store: MarksStore | null;
  /** What is in front: the box is of it. */
  readonly scope: string;
  readonly onSay: (text: string) => void;
  readonly ref?: Ref<RenameBoxHandle>;
}) {
  const [open, setOpen] = useState<(RenameRequest & { readonly n: number; readonly of: string }) | null>(
    null,
  );
  const count = useRef(0);
  useImperativeHandle(
    ref,
    () => ({
      open: (request) => {
        setOpen({ ...request, n: ++count.current, of: scope });
      },
    }),
    [scope],
  );
  if (open && open.of !== scope) setOpen(null);
  if (!open || !store) return null;
  return (
    <Box
      key={open.n}
      request={open}
      store={store}
      onSay={onSay}
      onClose={() => {
        setOpen(null);
      }}
    />
  );
}

function Box({
  request,
  store,
  onSay,
  onClose,
}: {
  readonly request: RenameRequest;
  readonly store: MarksStore;
  readonly onSay: (text: string) => void;
  readonly onClose: () => void;
}) {
  const { node, name, kind, rect, back } = request;
  const [text, setText] = useState(name);
  const [busy, setBusy] = useState<'no' | 'yes' | 'slow'>('no');
  const [failure, setFailure] = useState<{ readonly text: string; readonly name: string } | null>(
    null,
  );
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const gone = useRef(false);
  /** Of the rename under way. */
  const under = useRef<AbortController | null>(null);
  const original = originalName(node);
  const isOther = original !== null && original !== name;
  const canRestore = isRenamed(store.snapshot().renamed, node, name);
  const problem = text === name ? null : nameProblem(text, kind === 'class');

  /** The focus goes back first, if it is the box's to give: no frame on <body> in between. */
  const close = () => {
    if (box.current?.contains(document.activeElement)) back();
    onClose();
  };
  const submit = (to: string | null) => {
    if (busy !== 'no') return;
    if (to !== null) {
      if (to === name) {
        close();
        return;
      }
      if (nameProblem(to, kind === 'class') !== null) return;
    }
    setBusy('yes');
    setFailure(null);
    // The button is off from now on, and would lose the focus: Esc has to reach the box.
    field.current?.focus();
    const slow = setTimeout(() => {
      setBusy((b) => (b === 'yes' ? 'slow' : b));
    }, SLOW_RENAME_MS);
    const failed = (why: { readonly text: string; readonly name: string }) => {
      if (gone.current) {
        onSay(why.text);
        return;
      }
      setBusy('no');
      setFailure(why);
    };
    const abort = new AbortController();
    under.current = abort;
    store
      .rename(node, name, to, abort.signal)
      .then(
        (answer) => {
          if (answer && 'refused' in answer) failed(refusedText(answer));
          else if (!gone.current) close();
        },
        (e: unknown) => {
          failed({ text: errorText(e), name: '' });
        },
      )
      .finally(() => {
        clearTimeout(slow);
      });
  };

  useLayoutEffect(() => {
    gone.current = false;
    field.current?.focus();
    field.current?.select();
    // A menu that opened the box gives the focus away as it goes: taken back if nobody has it.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) field.current?.focus();
    });
    return () => {
      gone.current = true;
      cancelAnimationFrame(frame);
    };
  }, []);
  // Under the name, or over it with no room below.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const x = Math.max(8, Math.min(rect.left, window.innerWidth - el.offsetWidth - 8));
    const below = rect.bottom + 2;
    const fits = below + el.offsetHeight <= window.innerHeight;
    el.style.left = `${String(x)}px`;
    el.style.top = `${String(fits ? below : Math.max(0, rect.top - el.offsetHeight - 2))}px`;
  });
  // A press elsewhere closes a box with nothing new in it.
  const unchanged = text === name;
  useEffect(() => {
    if (!unchanged) return;
    const onPress = (e: PointerEvent) => {
      const at = e.composedPath()[0];
      if (at instanceof Node && !box.current?.contains(at)) onClose();
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [unchanged, onClose]);

  const label = strings.rename.box(plainText(name));
  return (
    <div
      ref={box}
      role="dialog"
      data-modeless
      aria-label={label}
      className={cx(styles.box)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        under.current?.abort();
        close();
      }}
    >
      <p className={cx(styles.label)}>
        <NamedIn sentence={label} name={plainText(name)} />
      </p>
      <input
        ref={field}
        aria-label={label}
        aria-describedby="forja-rename-hint forja-rename-said"
        aria-invalid={problem !== null || failure !== null}
        className={cx(styles.field, 'ident')}
        maxLength={MAX_RENAME_NAME}
        readOnly={busy !== 'no'}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFailure(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (!e.repeat) submit(text);
        }}
      />
      <p id="forja-rename-said" role="status" className={cx(styles.said)}>
        {busy === 'slow' ? (
          strings.rename.renaming
        ) : failure ? (
          failure.name ? (
            <NamedIn sentence={failure.text} name={failure.name} />
          ) : (
            failure.text
          )
        ) : problem ? (
          problemText(problem, text)
        ) : (
          ''
        )}
      </p>
      {isOther && (
        <p className={cx(styles.hint)}>
          {strings.rename.original} <OddName text={original} />
        </p>
      )}
      <div className={cx(styles.foot)}>
        <p id="forja-rename-hint" className={cx(styles.hint)}>
          {strings.rename.hint(keysText('undo'))}
        </p>
        {canRestore && (
          <Button
            isDisabled={busy !== 'no'}
            onPress={() => {
              submit(null);
            }}
          >
            {strings.rename.useOriginal}
          </Button>
        )}
      </div>
    </div>
  );
}
