// Frida and the devices (S5-03): what there is, what is missing and what to do about it. All that
// comes from the device is text, never markup.
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { copyText } from '../code/copy-text';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import type { FridaStore } from './frida-store';
import { cardOf, deviceLabels, factsOf, shownDevice } from './frida-view';
import { ScriptsSide } from './ScriptsSide';
import type { ScriptEditorHandle } from './ScriptEditor';
import type { ScriptsStore } from './scripts-store';
import { whyRefused } from './scripts-view';
import { ScriptView } from './ScriptView';
import { ProjectNotice } from '../project/ProjectNotice';
import styles from './FridaPane.module.css';

const s = strings.frida;

interface FridaPaneProps {
  readonly store: FridaStore;
  readonly scripts: ScriptsStore;
  /** Search is in front: the pane takes no focus. */
  readonly behind: boolean;
  /** Each change asks for the focus. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function FridaPane({ store, scripts: scriptsStore, behind, focusRequest, history, onLeave }: FridaPaneProps) {
  const { panel, chosen } = useSyncExternalStore(store.subscribe, store.snapshot);
  const scripts = useSyncExternalStore(scriptsStore.subscribe, scriptsStore.snapshot);
  const script = scripts.items.find((i) => i.state.id === scripts.chosen);
  // Whose name is being typed: another one on screen ends it.
  const [renaming, setRenaming] = useState<string | null>(null);
  const editor = useRef<ScriptEditorHandle>(null);
  const side = useRef<HTMLElement>(null);
  const toList = () => {
    const row = side.current?.querySelector<HTMLElement>('[role=option][aria-selected=true]');
    (row ?? region.current)?.focus({ preventScroll: true });
  };
  const region = useRef<HTMLElement>(null);
  // What was copied, and whether it could be: gone as soon as the card is about something else.
  const [copied, setCopied] = useState<{ readonly text: string; readonly done: boolean }>();

  useLayoutEffect(() => {
    store.run();
    scriptsStore.run();
  }, [store, scriptsStore]);

  const onFocusAsked = useEffectEvent(() => {
    // A hook just added takes it to its place in the editor.
    if (scriptsStore.snapshot().reveal) return;
    region.current?.focus({ preventScroll: true });
  });
  useLayoutEffect(() => {
    if (!behind) onFocusAsked();
  }, [focusRequest, behind]);

  const device = shownDevice(panel.devices, chosen);
  const card = cardOf(panel, device);
  const facts = factsOf(panel, device);
  const { copy } = card;
  const labels = deviceLabels(panel.devices);
  if (copied && copied.text !== copy?.text) setCopied(undefined);

  // A button that goes with its card leaves the focus in the pane.
  const inside = useRef(false);
  useLayoutEffect(() => {
    const el = region.current;
    if (inside.current && el && document.activeElement === document.body) {
      el.focus({ preventScroll: true });
    }
  }, [card.title, copy?.text, scripts, renaming]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onLeave();
  };

  return (
    <section
      ref={region}
      className={cx(styles.pane)}
      aria-label={s.region}
      tabIndex={-1}
      data-area="main"
      onKeyDown={onKeyDown}
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={(e) => {
        // Null also when what had it is gone: then the focus comes back here.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) inside.current = false;
      }}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <select
          className={cx(styles.device)}
          aria-label={s.device}
          value={device?.id ?? ''}
          disabled={panel.devices.length === 0}
          onChange={(e) => {
            store.choose(e.target.value);
          }}
        >
          {!device && <option value="">{s.states.noDevice.title}</option>}
          {panel.devices.map((d, i) => (
            <option key={d.id} value={d.id}>
              {labels[i]}
            </option>
          ))}
        </select>
        <span className={cx(styles.state)}>
          <span className={cx(styles.dot)} data-tone={card.tone} aria-hidden="true" />
          {card.title}
        </span>
      </div>
      <div className={cx(styles.main)}>
        <ScriptsSide
          ref={side}
          store={scriptsStore}
          scripts={scripts}
          device={card}
          onRename={() => {
            setRenaming(scriptsStore.snapshot().chosen);
          }}
          onOpen={() => {
            editor.current?.focus();
          }}
        />
        <div className={cx(styles.shown)}>
          {scripts.refusal && (
            <ProjectNotice
              message={`${scripts.refusal.file}: ${whyRefused(scripts.refusal)}`}
              onDismiss={() => {
                scriptsStore.dismissRefusal();
              }}
            />
          )}
          {script ? (
            <ScriptView
              key={script.state.id}
              editor={editor}
              store={scriptsStore}
              item={script}
              reveal={behind ? null : scripts.reveal}
              renaming={renaming === script.state.id}
              onRename={(on) => {
                setRenaming(on ? script.state.id : null);
              }}
              onNamed={toList}
              onLeave={toList}
            />
          ) : (
      <div className={cx(styles.scroll)}>
        <div className={cx(styles.card)}>
          {/* Always there, with its text changing: that is what is read out. */}
          <div role="status">
            <h2 className={cx(styles.title)}>
              <span className={cx(styles.dot)} data-tone={card.tone} aria-hidden="true" />
              {card.title}
            </h2>
            <p className={cx(styles.text)}>{card.text}</p>
          </div>
          {copy && <code className={cx(styles.copy)}>{copy.text}</code>}
          <div className={cx(styles.buttons)}>
            {copy && (
              <Button
                onPress={() => {
                  setCopied({ text: copy.text, done: copyText(copy.text) });
                }}
              >
                {copy.what === 'path' ? s.copyPath : s.copy}
              </Button>
            )}
            {!card.busy && (
              <Button
                onPress={() => {
                  setCopied(undefined);
                  store.check();
                }}
              >
                {s.again}
              </Button>
            )}
            <span className={cx(styles.said)} role="status">
              {copied
                ? copied.done
                  ? s.copied
                  : s.notCopied
                : panel.checking && !card.busy
                  ? s.checking
                  : ''}
            </span>
          </div>
        </div>
        {facts.length > 0 && (
          <dl className={cx(styles.facts)} aria-label={s.facts}>
            {facts.map(([name, value]) => (
              <div key={name} className={cx(styles.pair)}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {panel.computer.state === 'ready' && !panel.computer.info.java && (
          <p className={cx(styles.note)} role="note">
            {s.noJava}
          </p>
        )}
      </div>
          )}
        </div>
      </div>
    </section>
  );
}
