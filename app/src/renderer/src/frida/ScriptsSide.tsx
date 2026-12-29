// The left of the Frida tab (S5-05): the device, and the scripts of the project.
import { FilePlus2, X } from 'lucide-react';
import type { FridaLive } from '@shared/frida';
import { loadOf } from './live-view';
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react';
import { ListBox, ListBoxItem, Text } from 'react-aria-components';
import { formatCount } from '../format';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { PanelHead } from '../ui/PanelHead';
import { tagOf } from './scripts-view';
import type { ScriptsSnapshot, ScriptsStore } from './scripts-store';
import styles from './Scripts.module.css';

const s = strings.scripts;

/** What a new script has. */
const EMPTY = 'Java.perform(function () {\n  \n});\n';

interface ScriptsSideProps {
  readonly ref?: Ref<HTMLElement>;
  readonly store: ScriptsStore;
  readonly scripts: ScriptsSnapshot;
  /** The colour of its dot, and what it says. */
  readonly device: { readonly tone: string; readonly title: string };
  readonly live: FridaLive;
  /** The name of the one on screen is to be typed. */
  readonly onRename: () => void;
  /** Enter on a row: to what it opens. */
  readonly onOpen: () => void;
}

export function ScriptsSide({ ref, store, scripts, device, live, onRename, onOpen }: ScriptsSideProps) {
  const { items, chosen, deleted, loaded } = scripts;
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (matches(e.nativeEvent, 'undo')) {
      if (store.undoRemove()) e.preventDefault();
      return;
    }
    const inList = list.current?.contains(e.target as Node);
    if (!inList || chosen === null) return;
    if (matches(e.nativeEvent, 'markEdit')) onRename();
    else if (matches(e.nativeEvent, 'markDelete')) void store.remove(chosen);
    else return;
    e.preventDefault();
  };

  return (
    <aside ref={ref} className={cx(styles.side)} onKeyDownCapture={onKeyDown}>
      <button
        type="button"
        className={cx(styles.device)}
        aria-current={chosen === null}
        onClick={() => {
          store.choose(null);
        }}
      >
        {s.device}
        <span className={cx(styles.dot)} data-tone={device.tone} title={device.title} aria-hidden="true" />
      </button>
      <PanelHead
        title={s.title}
        meta={items.length > 0 ? formatCount(items.length) : undefined}
        actions={
          <IconButton
            label={s.add}
            isDisabled={!loaded}
            onPress={() => {
              void store.add('script.js', EMPTY, EMPTY.indexOf('\n});')).then((made) => {
                if (made && 'id' in made) onRename();
              });
            }}
          >
            <FilePlus2 {...iconProps} />
          </IconButton>
        }
      />
      {loaded && items.length === 0 && <p className={cx(styles.empty)}>{s.empty}</p>}
      {/* Without rows it would be a stop of the Tab key with nothing in it. */}
      {items.length > 0 && (
        <ListBox
          ref={list}
          aria-label={s.list}
          className={cx(styles.list)}
          items={items.map((item) => ({ id: item.state.id, item, load: loadOf(live, item) }))}
          selectionMode="single"
          selectionBehavior="replace"
          // Esc is of the pane: it goes to the tree.
          escapeKeyBehavior="none"
          selectedKeys={chosen === null ? [] : [chosen]}
          onSelectionChange={(keys) => {
            const [id] = keys === 'all' ? [] : keys;
            if (typeof id === 'string') store.choose(id);
          }}
          onAction={onOpen}
        >
          {({ item, load }) => {
            const tag = tagOf(item, load);
            return (
              <ListBoxItem textValue={item.state.file} className={cx(styles.row)}>
                <Text slot="label" className={cx(styles.file)}>
                  <OddName text={item.state.file} />
                </Text>
                {tag && (
                  <Text slot="description" className={cx(styles.tag)} data-warn={(tag !== 'off' && tag !== 'loaded') || undefined} data-in={tag === 'loaded' || undefined}>
                    {s.tags[tag]}
                  </Text>
                )}
              </ListBoxItem>
            );
          }}
        </ListBox>
      )}
      {items.length === 0 && <span className={cx(styles.grow)} />}
      <div role="status">
        {deleted && (
          <div className={cx(styles.deleted)}>
            <span className={cx(styles.file)}>
              <OddName text={s.removed(deleted.file)} />
            </span>
            <Button variant="ghost" onPress={() => store.undoRemove()}>
              {s.undo}
            </Button>
            <IconButton
              label={s.dismiss}
              onPress={() => {
                store.forgetDeleted();
              }}
            >
              <X {...iconProps} />
            </IconButton>
          </div>
        )}
      </div>
    </aside>
  );
}
