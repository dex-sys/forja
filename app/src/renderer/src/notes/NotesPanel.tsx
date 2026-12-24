import { Pencil, Search, Trash2, X } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Button as AriaButton,
  Collection,
  Tree,
  TreeItem,
  TreeItemContent,
  Virtualizer,
  type Key,
} from 'react-aria-components';
import type { Note } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { formatCount } from '../format';
import { shownText } from '../code/note-marks';
import { GroupContent, RESULT_LAYOUT, ResultRow } from '../code/ResultRows';
import { TreeLayout } from '../project/tree/tree-layout';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { isGlyphKind, KindGlyph } from '../ui/KindGlyph';
import { OddName } from '../ui/OddName';
import { TextField } from '../ui/TextField';
import { treeClass } from '../ui/TreeRow';
import { onSaveDrafts } from './drafts';
import { NoteBox } from './NoteBox';
import { memberName, rowName } from './names';
import { listNotes, type NoteRow } from './list';
import type { NotesStore } from './store';
import styles from './NotesPanel.module.css';

/** How many rows the list takes at once, and then in each frame: no frame over 50 ms. */
const FIRST_ROWS = 20;
const MORE_ROWS = 100;

/** The groups that hold the first `room` notes, the last one cut. */
function firstRows<G extends { readonly count: number; readonly children: readonly unknown[] }>(
  groups: readonly G[],
  room: number,
): G[] {
  let left = room;
  const taken: G[] = [];
  for (const group of groups) {
    if (left <= 0) break;
    const children = group.children.slice(0, left);
    left -= children.length;
    taken.push(children.length === group.count ? group : { ...group, children });
  }
  return taken;
}

interface NotesPanelProps {
  readonly store: NotesStore;
  /** Show the code a note is on. */
  readonly onOpen: (note: Note, found: NodeDescription) => void;
  /** Esc: the focus goes back to the code; the panel stays. */
  readonly onLeave: () => void;
  readonly onClose: () => void;
}

type Row =
  | {
      readonly id: string;
      readonly name: string;
      readonly where: string;
      readonly kind: string;
      readonly count: number;
      readonly children: readonly Row[];
    }
  | { readonly id: string; readonly entry: NoteRow; readonly children: readonly Row[] };

/**
 * Every note of the project (S3-05), by class and in the order of the code. Enter or a click
 * shows one in the code, F2 edits it here and Delete deletes it.
 */
export function NotesPanel({ store, onOpen, onLeave, onClose }: NotesPanelProps) {
  const { edits, names, failed, unread } = useSyncExternalStore(store.subscribe, store.snapshot);
  const { notes } = edits;
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<Key>>(new Set());
  // The note being edited, and where its row is.
  const [editing, setEditing] = useState<{ readonly id: string; readonly top: number } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const draft = useRef<{ readonly note: Note; text: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    store.describe(notes.map((n) => n.node));
  }, [store, notes]);

  const listed = useMemo(() => listNotes(notes, names, query), [notes, names, query]);
  const every = useMemo(
    () =>
      listed.groups.map((group) => ({
        id: group.id,
        name: group.name,
        where: group.where,
        kind: group.kind,
        count: group.notes.length,
        children: group.notes.map((entry) => ({ id: `note:${entry.note.id}`, entry, children: [] })),
      })),
    [listed],
  );
  // A long list is taken in steps; the rows already there are the same objects, so they cost
  // nothing again.
  const [room, setRoom] = useState(0);
  const total = every.reduce((sum, group) => sum + group.count, 0);
  useEffect(() => {
    if (room >= total) return;
    const frame = requestAnimationFrame(() => {
      setRoom((now) => (now === 0 ? FIRST_ROWS : now + MORE_ROWS));
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [room, total]);
  const rows = useMemo<Row[]>(() => firstRows(every, room), [every, room]);
  const expanded = useMemo(
    () => new Set(rows.map((r) => r.id).filter((id) => !collapsed.has(id))),
    [rows, collapsed],
  );

  /** Puts the focus on a note's row, or the first; the list draws it a frame or two later. */
  const focusRow = (key?: string) => {
    let tries = 0;
    const attempt = () => {
      const all = list.current?.querySelectorAll<HTMLElement>('[role=row][data-key]') ?? [];
      const row = [...all].find((r) => r.dataset.key === key) ?? (key === undefined ? all[0] : undefined);
      if (row) row.focus();
      else if (++tries < 10) requestAnimationFrame(attempt);
      else panel.current?.focus();
    };
    requestAnimationFrame(attempt);
  };

  // Opened: the first row takes the focus, or the panel while there is none.
  const ready = !listed.loading && (total === 0 || room > 0);
  const first = useRef(true);
  useEffect(() => {
    if (failed) panel.current?.focus();
  }, [failed]);
  useEffect(() => {
    if (!ready || !first.current) return;
    first.current = false;
    panel.current?.focus();
    if (notes.length) focusRow();
  }, [ready, notes.length]);

  const entries = new Map<string, NoteRow>(
    listed.groups.flatMap((g) => g.notes.map((e) => [`note:${e.note.id}`, e] as const)),
  );
  const open = (key: Key) => {
    const entry = entries.get(String(key));
    if (entry?.found) onOpen(entry.note, entry.found);
  };
  /** Closes the box. What was written in it is saved, as nothing says to drop it. */
  const keepDraft = () => {
    const now = draft.current;
    draft.current = null;
    setEditing(null);
    if (now && now.text !== now.note.text && now.text.trim() !== '') store.write(now.note, now.text);
  };
  const edit = (key: string) => {
    const entry = entries.get(key);
    if (entry && entry.note.id === draft.current?.note.id) {
      box.current?.querySelector('textarea')?.focus();
      return;
    }
    const row = [...(list.current?.querySelectorAll<HTMLElement>('[role=row][data-key]') ?? [])].find(
      (r) => r.dataset.key === key,
    );
    const around = panel.current?.getBoundingClientRect();
    if (!entry || !around) return;
    const top = row ? row.getBoundingClientRect().top - around.top : 0;
    keepDraft();
    draft.current = { note: entry.note, text: entry.note.text };
    setEditing({ id: entry.note.id, top });
  };
  const remove = (id: string) => {
    // The focus goes to the row that takes its place.
    const keys: string[] = [...entries.keys()];
    const at = keys.indexOf(`note:${id}`);
    const next = keys[at + 1] ?? keys[at - 1];
    if (draft.current?.note.id === id) {
      draft.current = null;
      setEditing(null);
    }
    store.delete(id);
    if (next !== undefined) focusRow(next);
    else panel.current?.focus();
  };

  const renderRow = (row: Row) => {
    if (!('entry' in row)) {
      return (
        <TreeItem id={row.id} textValue={row.name} hasChildItems className={treeClass.row}>
          <TreeItemContent>
            {({ level }) => (
              <GroupContent
                level={level}
                glyph={isGlyphKind(row.kind) ? <KindGlyph kind={row.kind} /> : null}
                name={row.name}
                where={row.where}
                count={formatCount(row.count)}
              />
            )}
          </TreeItemContent>
          <Collection items={row.children}>{renderRow}</Collection>
        </TreeItem>
      );
    }
    const { note, found } = row.entry;
    const member = rowName(note.node, found);
    const text = shownText(note.text);
    const spoken = memberName(note.node, found);
    return (
      <TreeItem id={row.id} textValue={`${member}: ${text}`} className={treeClass.row}>
        <TreeItemContent>
          {({ level }) => (
            <ResultRow level={level}>
              <span className={styles.indent} />
              <span className={cx(styles.member, 'ident')}>
                <OddName text={member} />
              </span>
              <span className={cx(styles.text)}>{text}</span>
              <span className={cx(styles.rowActions)}>
                <AriaButton
                  className={cx(styles.rowButton)}
                  aria-label={strings.notes.edit(spoken)}
                  onPress={() => {
                    edit(row.id);
                  }}
                >
                  <Pencil {...iconProps} size={13} />
                </AriaButton>
                <AriaButton
                  className={cx(styles.rowButton)}
                  aria-label={strings.notes.remove(spoken)}
                  onPress={() => {
                    remove(note.id);
                  }}
                >
                  <Trash2 {...iconProps} size={13} />
                </AriaButton>
              </span>
            </ResultRow>
          )}
        </TreeItemContent>
      </TreeItem>
    );
  };

  const edited = editing && notes.find((n) => n.id === editing.id);
  // A press elsewhere closes a box with nothing new in it, as in the code.
  useEffect(() => {
    if (!editing) return;
    const onPress = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      const now = draft.current;
      if (!now || now.text === now.note.text) {
        draft.current = null;
        setEditing(null);
      }
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [editing]);
  // Its note is not there any more (undone, or the file was read again), the panel goes, or the
  // project is about to close or to be saved.
  const keep = useRef(keepDraft);
  useLayoutEffect(() => {
    keep.current = keepDraft;
  });
  const gone = editing !== null && !edited;
  useEffect(() => {
    if (gone) keep.current();
  }, [gone]);
  useEffect(() => {
    const save = () => {
      keep.current();
    };
    const forget = onSaveDrafts(save);
    return () => {
      forget();
      save();
    };
  }, []);
  const closeEditor = () => {
    const id = editing?.id;
    draft.current = null;
    setEditing(null);
    if (id !== undefined) focusRow(`note:${id}`);
  };

  return (
    <section
      ref={panel}
      tabIndex={-1}
      className={cx(styles.panel)}
      data-area="usages"
      aria-label={strings.notes.region}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.repeat || e.nativeEvent.defaultPrevented) return;
        if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onLeave();
      }}
    >
      <header className={cx(styles.head)}>
        <h2 className={cx(styles.title)}>{strings.notes.title}</h2>
        <div className={cx(styles.filter)}>
          <TextField
            label={strings.notes.filter}
            hideLabel
            placeholder={strings.notes.placeholder}
            value={query}
            onChange={setQuery}
            icon={<Search {...iconProps} size={14} />}
          />
        </div>
        <AriaButton className={cx(styles.close)} aria-label={strings.notes.closePanel} onPress={onClose}>
          <X {...iconProps} size={14} />
        </AriaButton>
      </header>
      {notes.length === 0 ? (
        <p className={cx(styles.hint)}>{strings.notes.empty}</p>
      ) : listed.loading && failed ? (
        <div role="alert" className={cx(styles.failed)}>
          <p>{strings.notes.failed}</p>
          <Button
            onPress={() => {
              store.retry();
            }}
          >
            {strings.notes.again}
          </Button>
        </div>
      ) : listed.loading ? (
        <p className={cx(styles.hint)}>{strings.notes.loading}</p>
      ) : total === 0 ? (
        <p className={cx(styles.hint)}>{strings.notes.noMatch(query)}</p>
      ) : (
        <div
          className={cx(styles.list)}
          onKeyDownCapture={(e) => {
            const key = (e.target as Element).closest<HTMLElement>('[role=row]')?.dataset.key;
            if (!key || !entries.has(key)) return;
            const native = e.nativeEvent;
            if (matches(native, 'noteEdit')) edit(key);
            else if (matches(native, 'noteDelete')) remove(key.slice('note:'.length));
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <Virtualizer layout={TreeLayout} layoutOptions={RESULT_LAYOUT}>
            <Tree
              ref={list}
              aria-label={strings.notes.list}
              escapeKeyBehavior="none"
              className={cx(treeClass.tree, styles.tree)}
              items={rows}
              selectionMode="single"
              selectionBehavior="replace"
              expandedKeys={expanded}
              onExpandedChange={(keys) => {
                setCollapsed(new Set(rows.map((r) => r.id).filter((id) => !keys.has(id))));
              }}
              onAction={open}
              dependencies={[notes]}
            >
              {renderRow}
            </Tree>
          </Virtualizer>
        </div>
      )}
      <p className={cx(styles.foot)} role="status">
        {strings.notes.count(notes.length)}
        {unread > 0 && ` ${strings.notes.unread(unread)}`}
      </p>
      {edited && (
        <NoteBox
          ref={box}
          onDraft={(text) => {
            if (draft.current) draft.current.text = text;
          }}
          key={edited.id}
          member={memberName(edited.node, names.get(edited.node))}
          text={edited.text}
          isNew={false}
          style={{ left: 32, top: Math.max(0, editing.top - 80) }}
          onSave={(text) => {
            if (!store.write(edited, text)) return false;
            if (text.trim() === '') {
              draft.current = null;
              setEditing(null);
              panel.current?.focus();
            } else closeEditor();
            return true;
          }}
          onDelete={() => {
            draft.current = null;
            setEditing(null);
            remove(edited.id);
          }}
          onCancel={closeEditor}
        />
      )}
    </section>
  );
}
