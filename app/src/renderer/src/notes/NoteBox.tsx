import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import { MAX_NOTE_TEXT } from '@shared/project-file';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import styles from './NoteBox.module.css';

interface NoteBoxProps {
  /** What the note is on. */
  readonly member: string;
  /** The text it has; '' for a new one. */
  readonly text: string;
  readonly isNew: boolean;
  /** Each change of the text, for what has to keep it if the box goes. */
  readonly onDraft?: (text: string) => void;
  readonly onSave: (text: string) => void;
  readonly onDelete: () => void;
  readonly onCancel: () => void;
  readonly style?: CSSProperties;
  readonly ref?: Ref<HTMLDivElement>;
}

/**
 * Where a note is written (S3-05): Enter saves, Shift+Enter starts a line, Esc cancels. Saved
 * with no text, the note is deleted.
 */
export function NoteBox({
  member,
  text: initial,
  isNew,
  onDraft,
  onSave,
  onDelete,
  onCancel,
  style,
  ref,
}: NoteBoxProps) {
  const [text, setText] = useState(initial);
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
  const label = strings.notes.box(member);
  return (
    <div
      ref={ref}
      role="dialog"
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
        maxLength={MAX_NOTE_TEXT}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onDraft?.(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onSave(text);
        }}
      />
      <div className={cx(styles.foot)}>
        <p id="forja-note-hint" className={cx(styles.hint)}>
          {strings.notes.hint}
        </p>
        {!isNew && <Button onPress={onDelete}>{strings.notes.delete}</Button>}
        <Button
          onPress={() => {
            onSave(text);
          }}
        >
          {strings.notes.save}
        </Button>
      </div>
    </div>
  );
}
