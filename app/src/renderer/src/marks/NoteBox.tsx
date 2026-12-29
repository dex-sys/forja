import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import {
  MAX_BOOKMARK_NAME,
  MAX_BOOKMARKS,
  MAX_NOTE_TEXT,
  MAX_NOTES,
} from '@shared/project-file';
import { formatCount } from '../format';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import styles from './NoteBox.module.css';

/** What the box writes: a note, or a bookmark's name, which is one line. */
const KINDS = {
  note: { words: strings.notes, maxLength: MAX_NOTE_TEXT, most: MAX_NOTES },
  bookmark: { words: strings.bookmarks, maxLength: MAX_BOOKMARK_NAME, most: MAX_BOOKMARKS },
} as const;

interface NoteBoxProps {
  readonly kind?: keyof typeof KINDS;
  /** What the note is on. */
  readonly member: string;
  /** The text it has; '' for a new one. */
  readonly text: string;
  readonly isNew: boolean;
  /** Each change of the text, for what has to keep it if the box goes. */
  readonly onDraft?: (text: string) => void;
  /** False if the note cannot be kept: the box stays, and says so. */
  readonly onSave: (text: string) => boolean;
  /** Why it cannot, if not for want of room. */
  readonly refused?: string | undefined;
  /** Not offered for a name: the bookmark stays. */
  readonly onDelete?: () => void;
  readonly onCancel: () => void;
  readonly style?: CSSProperties;
  readonly ref?: Ref<HTMLDivElement>;
}

/**
 * Where a note is written (S3-05): Enter saves, Shift+Enter starts a line, Esc cancels. Saved
 * with no text, the note is deleted. A bookmark's name is written here too (S3-04).
 */
export function NoteBox({
  kind = 'note',
  member,
  text: initial,
  isNew,
  onDraft,
  onSave,
  refused,
  onDelete,
  onCancel,
  style,
  ref,
}: NoteBoxProps) {
  const [text, setText] = useState(initial);
  const [full, setFull] = useState(false);
  const save = () => {
    setFull(!onSave(text));
  };
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const at = field.current;
    at?.focus();
    at?.setSelectionRange(at.value.length, at.value.length);
  }, []);
  // A menu that opened the box gives the focus away as it goes: taken back once it has.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) field.current?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);
  const { words, maxLength, most } = KINDS[kind];
  const label = words.box(member);
  return (
    <div
      ref={ref}
      role="dialog"
      data-modeless
      aria-label={label}
      className={cx(styles.box)}
      style={style}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <p className={cx(styles.label)}>
        <OddName text={label} />
      </p>
      <textarea
        ref={field}
        aria-label={label}
        aria-describedby="forja-note-hint"
        className={cx(styles.field, 'ident')}
        rows={1}
        maxLength={maxLength}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onDraft?.(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.ctrlKey || e.nativeEvent.isComposing) return;
          if (e.shiftKey && kind === 'note') return;
          e.preventDefault();
          save();
        }}
      />
      <div className={cx(styles.foot)}>
        <p id="forja-note-hint" className={cx(styles.hint)}>
          {words.hint}
        </p>
        {!isNew && onDelete && <Button onPress={onDelete}>{strings.notes.delete}</Button>}
        <Button onPress={save}>{strings.notes.save}</Button>
      </div>
      {full && (
        <p role="alert" className={cx(styles.full)}>
          {refused ?? words.full(formatCount(most))}
        </p>
      )}
    </div>
  );
}
