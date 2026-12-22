import type { ReactNode } from 'react';
import { strings } from '../strings';
import { cx } from './cx';
import {
  around,
  codeLabel,
  hasOdd,
  oddCodePoints,
  runs,
  writePoints,
  type Run,
  type Span,
} from './odd-chars';
import styles from './OddName.module.css';

/** One run: underlined if not ASCII, spelled by its code if it cannot be seen. */
function piece(run: Run, key: number): ReactNode {
  if (!run.odd) return run.text;
  return (
    <span key={key} className={cx(styles.char, run.unseen && styles.unseen)}>
      {run.unseen ? codeLabel(run.text.codePointAt(0) ?? 0) : run.text}
    </span>
  );
}

/** Cuts the list where `key` changes. */
function groups<T>(list: readonly Run[], key: (run: Run) => T): { value: T; runs: Run[] }[] {
  const out: { value: T; runs: Run[] }[] = [];
  for (const run of list) {
    const value = key(run);
    const last = out.at(-1);
    if (last?.value === value) last.runs.push(run);
    else out.push({ value, runs: [run] });
  }
  return out;
}

interface OddNameProps {
  /** A name, or a line of code holding some. */
  readonly text: string;
  /** What a filter or a search matched, drawn in `<mark>`. */
  readonly matches?: readonly Span[] | undefined;
  readonly matchClass?: string | undefined;
  /** The names in a line of code; by default the whole text is one name. */
  readonly names?: readonly Span[] | undefined;
}

/**
 * A name from the APK with its non-ASCII characters marked (S2-21). An ASCII one is drawn as
 * plain text and `<mark>`s, with no element of its own.
 */
export function OddName({ text, matches = [], matchClass, names }: OddNameProps) {
  const spans: readonly Span[] = names ?? (hasOdd(text) ? [[0, text.length]] : []);
  if (matches.length === 0 && spans.length === 0) return text;
  return groups(runs(text, matches, spans), (run) => run.marked).map((group, i) => {
    const content = groups(group.runs, (run) => run.name).map((name, j) => {
      const span = name.value < 0 ? undefined : spans[name.value];
      const pieces = name.runs.map(piece);
      return span ? (
        <span key={j} className={styles.name} data-odd={writePoints(oddCodePoints(text.slice(...span)))}>
          {pieces}
        </span>
      ) : (
        pieces
      );
    });
    return group.value ? (
      <mark key={i} className={matchClass}>
        {content}
      </mark>
    ) : (
      content
    );
  });
}

/** The small `U+` beside a name in the tree and the tabs: it stays when the name is cut. */
export function OddTag({ points }: { readonly points: readonly number[] }) {
  if (points.length === 0) return null;
  return (
    <span className={styles.tag} data-odd={writePoints(points)} aria-hidden="true">
      {strings.odd.tag}
    </span>
  );
}

/** A sentence of the app that names something from the APK: only the name is marked. */
export function NamedIn({ sentence, name }: { readonly sentence: string; readonly name: string }) {
  const parts = around(sentence, name);
  if (!parts) return sentence;
  return (
    <>
      {parts[0]}
      <OddName text={name} />
      {parts[1]}
    </>
  );
}
