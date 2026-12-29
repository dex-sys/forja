// The script on screen (S5-05): its bar, what is wrong with it or has to be decided, and its editor.
import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Switch } from '../ui/Switch';
import { TextField } from '../ui/TextField';
import { ScriptEditor, type ScriptEditorHandle } from './ScriptEditor';
import { textOf, type ScriptItem, type ScriptsSnapshot, type ScriptsStore } from './scripts-store';
import { fileOf, whyRefused } from './scripts-view';
import styles from './Scripts.module.css';

const s = strings.scripts;

interface ScriptViewProps {
  readonly editor: Ref<ScriptEditorHandle>;
  readonly store: ScriptsStore;
  readonly item: ScriptItem;
  readonly reveal: ScriptsSnapshot['reveal'];
  readonly renaming: boolean;
  /** `done`: the focus was in the name. */
  readonly onRename: (renaming: boolean) => void;
  /** Esc in the editor. */
  readonly onLeave: () => void;
}

export function ScriptView({ editor, store, item, reveal, renaming, onRename, onLeave }: ScriptViewProps) {
  const { state, draft, conflict, failed } = item;
  const { id, file } = state;
  const text = textOf(item);
  const problem = 'problem' in state ? state.problem : null;
  return (
    <div className={cx(styles.view)}>
      <div className={cx(styles.tools)}>
        {renaming ? (
          <NameField
            file={file}
            onName={async (name) => {
              const refused = await store.rename(id, name);
              return refused && whyRefused(refused);
            }}
            onDone={() => {
              onRename(false);
            }}
          />
        ) : (
          <h2 className={cx(styles.name)}>
            <OddName text={file} />
          </h2>
        )}
        {!renaming && !problem && !conflict && (
          <span className={cx(styles.said)} data-bad={failed !== null || undefined} role="status">
            {failed ? s.notSaved(whyRefused(failed)) : draft === null ? s.saved : s.writing}
          </span>
        )}
        <span className={cx(styles.grow)} />
        {!problem && (
          <span className={cx(styles.toggle)}>
            <span aria-hidden="true">{s.enabled}</span>
            <Switch
              label={s.enabled}
              isSelected={state.enabled}
              onChange={(on) => void store.enable(id, on)}
            />
          </span>
        )}
        <IconButton
          label={s.rename}
          isDisabled={problem !== null}
          onPress={() => {
            onRename(true);
          }}
        >
          <Pencil {...iconProps} />
        </IconButton>
        <IconButton label={s.remove} isDisabled={draft !== null && conflict} onPress={() => void store.remove(id)}>
          <Trash2 {...iconProps} />
        </IconButton>
      </div>
      {conflict ? (
        <Conflict store={store} item={item} />
      ) : (
        'approved' in state &&
        !state.approved && (
          <Decide title={s.review.title} text={s.review.text}>
            <Button onPress={() => void store.approve(id, state.text)} isDisabled={draft !== null}>
              {s.review.done}
            </Button>
          </Decide>
        )
      )}
      {text === null ? (
        <div className={cx(styles.problem)}>
          <p>{problem && s.problems[problem]}</p>
          <p className={cx(styles.said)}>{problem === 'missing' ? s.missingHint : s.problemHint}</p>
          <Button onPress={() => void store.remove(id)}>{s.removeMissing}</Button>
        </div>
      ) : (
        <ScriptEditor ref={editor} store={store} id={id} text={text} reveal={reveal} onLeave={onLeave} />
      )}
    </div>
  );
}

/** Something the user has to say before the script goes on. */
function Decide({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={cx(styles.decide)} role="group" aria-label={title}>
      <div className={cx(styles.decideText)}>
        <strong>{title}</strong>
        <span>{text}</span>
      </div>
      {children}
    </div>
  );
}

function Conflict({ store, item }: { readonly store: ScriptsStore; readonly item: ScriptItem }) {
  const { state } = item;
  const c = s.conflict;
  const gone = 'problem' in state && state.problem === 'missing';
  const wrong = 'problem' in state && state.problem !== 'missing' ? state.problem : null;
  return (
    <Decide title={wrong ? c.wrong(s.problems[wrong]) : gone ? c.gone : c.changed} text={wrong ? '' : c.text}>
      {!wrong && (
        <Button onPress={() => void store.keepMine(state.id)}>{gone ? c.again : c.mine}</Button>
      )}
      <Button
        onPress={() => {
          store.loadTheirs(state.id);
        }}
      >
        {gone || wrong ? c.discard : c.theirs}
      </Button>
    </Decide>
  );
}

function NameField({
  file,
  onName,
  onDone,
}: {
  readonly file: string;
  /** Why it cannot be called so, or null once it is. */
  readonly onName: (name: string) => Promise<string | null>;
  readonly onDone: () => void;
}) {
  const [name, setName] = useState(file);
  const [wrong, setWrong] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useEffect(() => {
    input.current?.focus();
    // The ending stays: only what comes before it is typed over.
    input.current?.setSelectionRange(0, file.length - '.js'.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = () => {
    over.current = true;
    onDone();
  };
  const take = async (leaving: boolean) => {
    if (over.current) return;
    const why = name.trim() === '' || name === file ? null : await onName(fileOf(name));
    // Left with a name that cannot be, it keeps the one it had.
    if (why === null || leaving) done();
    else setWrong(why);
  };
  return (
    <div className={cx(styles.naming)}>
      <TextField
        label={s.name}
        hideLabel
        inputRef={input}
        value={name}
        onChange={(value) => {
          setName(value);
          setWrong(null);
        }}
        isInvalid={wrong !== null}
        errorMessage={wrong ?? undefined}
        spellCheck="false"
        onBlur={() => void take(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void take(false);
          else if (e.key === 'Escape') done();
          else {
            e.continuePropagation();
            return;
          }
          e.preventDefault();
        }}
      />
    </div>
  );
}
