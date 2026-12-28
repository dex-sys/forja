import { ArrowDown, ArrowUp, CaseSensitive, CircleAlert, Regex, Search, WholeWord, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { ToggleButton } from 'react-aria-components';
import { formatCount } from '../format';
import { keysOf } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { Tooltip, TooltipTrigger } from '../ui/Tooltip';
import type { FindStatus } from './CodeView';
import type { FindSpec } from './find';
import { symbolTipShown } from './symbol-tip';
import styles from './FindBar.module.css';

/** The keys of the find bar (S2-08), for its tooltips and the pane that answers them. */
export const FIND_KEYS = {
  next: keysOf('findNext'),
  previous: keysOf('findPrevious'),
  close: keysOf('findClose'),
  caseSensitive: keysOf('matchCase'),
  wholeWord: keysOf('wholeWord'),
  regexp: keysOf('regexp'),
};

/** The option each Alt+letter turns on or off. */
export const FIND_OPTION_KEYS: Readonly<Record<string, keyof FindSpec>> = {
  c: 'caseSensitive',
  w: 'wholeWord',
  r: 'regexp',
};

interface CodeFindBarProps {
  readonly spec: FindSpec;
  /** How the search goes in the code on screen; null with no code on screen. */
  readonly status: FindStatus | null;
  readonly onChange: (spec: FindSpec) => void;
  readonly onStep: (dir: -1 | 1) => void;
  readonly onClose: () => void;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}

interface FindBarProps {
  /** What the bar searches, for screen readers. */
  readonly label: string;
  readonly text: string;
  /** Where the selection is among the matches, or why there are none. */
  readonly count: { readonly text: string; readonly error: boolean };
  /** There is a match to step to. */
  readonly some: boolean;
  readonly onText: (text: string) => void;
  readonly onStep: (dir: -1 | 1) => void;
  readonly onClose: () => void;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  /** The search's toggles, if it has any. */
  readonly options?: ReactNode;
}

/** What the count says: where the selection is among the matches, or why there are none. */
function countOf(spec: FindSpec, status: FindStatus | null): { text: string; error: boolean } {
  if (!status || spec.search === '') return { text: '', error: false };
  if (!status.valid) return { text: strings.find.invalid, error: true };
  if (status.total === 0) return { text: strings.find.none, error: false };
  const total = formatCount(status.total) + (status.capped ? '+' : '');
  return {
    text:
      status.current >= 0
        ? strings.find.of(formatCount(status.current + 1), total)
        : strings.find.matches(status.total, total),
    error: false,
  };
}

/** One of the search's options, on or off, with its shortcut in the tooltip. */
export function Option({
  label,
  keys,
  isSelected,
  onChange,
  children,
}: {
  readonly label: string;
  readonly keys: readonly string[];
  readonly isSelected: boolean;
  readonly onChange: (on: boolean) => void;
  readonly children: ReactNode;
}) {
  return (
    <TooltipTrigger>
      <ToggleButton
        aria-label={label}
        isSelected={isSelected}
        onChange={onChange}
        className={cx(styles.option)}
      >
        {children}
      </ToggleButton>
      <Tooltip>
        {label}
        <Shortcut keys={keys} />
      </Tooltip>
    </TooltipTrigger>
  );
}

/**
 * A find bar: the text, where the selection is among the matches, its options and the way between
 * matches. Esc closes it. The code's (S2-08) and the graph's (S3-18).
 */
export function FindBar({
  label,
  text,
  count,
  some,
  onText,
  onStep,
  onClose,
  inputRef,
  options,
}: FindBarProps) {
  // Esc anywhere in the bar (its field, an option, a button) closes it. On the window, in the
  // capture phase: a tooltip on show listens on the document and keeps Esc to close itself, and
  // the pane would take it back to the tree.
  const bar = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (!(e.target instanceof Node) || !bar.current?.contains(e.target)) return;
      // The tip of a symbol goes first (S2-13), and it listens here too, after the bar.
      if (symbolTipShown()) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  return (
    <div
      role="search"
      aria-label={label}
      className={cx(styles.bar)}
      ref={bar}
    >
      <div className={cx(styles.box, count.error && styles.invalid)}>
        <Search {...iconProps} size={14} className={cx(styles.icon)} />
        <input
          ref={inputRef}
          className={cx(styles.input)}
          aria-label={strings.find.field}
          placeholder={strings.find.field}
          spellCheck={false}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            onText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onStep(e.shiftKey ? -1 : 1);
            }
          }}
        />
        <span
          className={cx(styles.count, count.error && styles.countError)}
          role="status"
          aria-live="polite"
        >
          {count.error && <CircleAlert {...iconProps} size={12} />}
          {count.text}
        </span>
      </div>
      {options}
      <div className={cx(styles.moves)}>
        <IconButton
          label={strings.find.previous}
          shortcut={FIND_KEYS.previous}
          isDisabled={!some}
          onPress={() => {
            onStep(-1);
          }}
        >
          <ArrowUp {...iconProps} />
        </IconButton>
        <IconButton
          label={strings.find.next}
          shortcut={FIND_KEYS.next}
          isDisabled={!some}
          onPress={() => {
            onStep(1);
          }}
        >
          <ArrowDown {...iconProps} />
        </IconButton>
        <IconButton label={strings.find.close} shortcut={FIND_KEYS.close} onPress={onClose}>
          <X {...iconProps} />
        </IconButton>
      </div>
    </div>
  );
}

/**
 * Find in the code on screen (S2-08), with its three options. It stays open from class to class.
 */
export function CodeFindBar({ spec, status, onChange, ...bar }: CodeFindBarProps) {
  return (
    <FindBar
      {...bar}
      label={strings.find.region}
      text={spec.search}
      count={countOf(spec, status)}
      some={status !== null && status.total > 0}
      onText={(search) => {
        onChange({ ...spec, search });
      }}
      options={
        <div className={cx(styles.options)} role="group" aria-label={strings.find.options}>
          <Option
            label={strings.find.matchCase}
            keys={FIND_KEYS.caseSensitive}
            isSelected={spec.caseSensitive}
            onChange={(caseSensitive) => {
              onChange({ ...spec, caseSensitive });
            }}
          >
            <CaseSensitive {...iconProps} />
          </Option>
          <Option
            label={strings.find.wholeWord}
            keys={FIND_KEYS.wholeWord}
            isSelected={spec.wholeWord}
            onChange={(wholeWord) => {
              onChange({ ...spec, wholeWord });
            }}
          >
            <WholeWord {...iconProps} />
          </Option>
          <Option
            label={strings.find.regexp}
            keys={FIND_KEYS.regexp}
            isSelected={spec.regexp}
            onChange={(regexp) => {
              onChange({ ...spec, regexp });
            }}
          >
            <Regex {...iconProps} />
          </Option>
        </div>
      }
    />
  );
}
