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
import { cardOf, deviceLabels, factsOf, serverPart, shownDevice } from './frida-view';
import { InstallDialog } from './InstallDialog';
import { PatchDialog } from './PatchDialog';
import { ScriptsSide } from './ScriptsSide';
import type { ScriptEditorHandle } from './ScriptEditor';
import type { ScriptsStore } from './scripts-store';
import { whyRefused } from './scripts-view';
import { ScriptView } from './ScriptView';
import { matches } from '../shortcuts/shortcuts';
import { PanelSplitter } from '../ui/PanelSplitter';
import { ConsoleView } from './ConsoleView';
import { CONSOLE_HEIGHT } from './live-store';
import { loadOf } from './live-view';
import { SessionBar } from './SessionBar';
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
  const session = useSyncExternalStore(store.live.subscribe, store.live.snapshot);
  const attached = session.live.session.state === 'attached';
  const script = scripts.items.find((i) => i.state.id === scripts.chosen);
  // Whose name is being typed: another one on screen ends it.
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'patch' | 'install' | null>(null);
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
  const own = panel.servers.find((v) => v.id === device?.id);
  const server = serverPart(own, device);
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
  }, [card.title, copy?.text, server?.actions.length, own?.own.state, scripts, renaming, session]);

  // The button that a dialog was opened from has the focus again, unless another dialog came between.
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (dialog !== null) opened.current = true;
    if (dialog !== null || !opened.current) return;
    opened.current = false;
    const timer = setTimeout(() => {
      if (document.activeElement === document.body) region.current?.focus({ preventScroll: true });
    }, 60);
    return () => {
      clearTimeout(timer);
    };
  }, [dialog]);

  // Before the editor, that would add a line.
  const onRunKey = (e: ReactKeyboardEvent) => {
    if (!script || !matches(e.nativeEvent, 'runScript')) return;
    e.preventDefault();
    e.stopPropagation();
    if (attached && !e.repeat) void store.live.load(scriptsStore, script.state.id);
  };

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
      onKeyDownCapture={onRunKey}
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
        {device && own?.own.state === 'on' && (
          <Button
            variant="ghost"
            onPress={() => {
              store.server(device.id, 'stop');
            }}
          >
            {s.server.stopShort}
          </Button>
        )}
        <SessionBar store={store.live} scripts={scriptsStore} device={device} />
      </div>
      <div className={cx(styles.main)}>
        <ScriptsSide
          ref={side}
          store={scriptsStore}
          scripts={scripts}
          device={card}
          live={session.live}
          onRename={() => {
            setRenaming(scriptsStore.snapshot().chosen);
          }}
          onOpen={() => {
            editor.current?.focus();
          }}
        />
        <div className={cx(styles.shown)}>
          {session.begun && session.full ? null : (
          <>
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
              load={attached ? { state: loadOf(session.live, script) } : null}
              onLoad={() => void store.live.load(scriptsStore, script.state.id)}
              onUnload={() => {
                store.live.unload(script.state.id);
              }}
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
          <p className={cx(styles.server)} role="status" data-wrong={server?.wrong ? true : undefined}>
            {server?.text}
          </p>
          <div className={cx(styles.buttons)}>
            {device &&
              server?.actions.map(({ action, label, first }) => (
                <Button
                  key={action}
                  {...(first ? { variant: 'primary' as const } : {})}
                  onPress={() => {
                    store.server(device.id, action);
                  }}
                >
                  {label}
                </Button>
              ))}
            {copy && (
              <Button
                onPress={() => {
                  setCopied({ text: copy.text, done: copyText(copy.text) });
                }}
              >
                {copy.what === 'path' ? s.copyPath : s.copy}
              </Button>
            )}
            {panel.computer.state === 'ready' && (
              <Button
                onPress={() => {
                  setDialog('patch');
                }}
              >
                {s.patch.open}
              </Button>
            )}
            {panel.adb.state === 'ready' && (
              <Button
                onPress={() => {
                  setDialog('install');
                }}
              >
                {s.install.openDialog}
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
          </>
          )}
          {session.begun && (
            <>
              {!session.full && (
                <PanelSplitter
                  orientation="horizontal"
                  reversed
                  size={session.height}
                  min={CONSOLE_HEIGHT.min}
                  max={CONSOLE_HEIGHT.max}
                  defaultSize={CONSOLE_HEIGHT.initial}
                  onSizeChange={(height) => {
                    store.live.layout({ height });
                  }}
                  label={s.console.resize}
                />
              )}
              <div
                className={cx(styles.console)}
                data-full={session.full || undefined}
                style={session.full ? undefined : { height: session.height }}
              >
                <ConsoleView
                  live={store.live}
                  scripts={scriptsStore}
                  onPlace={(id, line, column) => {
                    if (session.full) store.live.layout({ full: false });
                    scriptsStore.goTo(id, line, column);
                  }}
                  onLeave={toList}
                />
              </div>
            </>
          )}
        </div>
      </div>
      {dialog === 'patch' && (
        <PatchDialog
          arch={device ? device.arch : null}
          onClose={() => {
            setDialog(null);
          }}
          onInstall={() => {
            setDialog('install');
          }}
        />
      )}
      {dialog === 'install' && (
        <InstallDialog
          devices={panel.devices}
          onClose={() => {
            setDialog(null);
          }}
          onOpen={(opened) => {
            setDialog(null);
            store.choose(opened.device);
            // One session at a time: the one before ends.
            if (session.live.session.state !== 'none') store.live.detach();
            void store.live.attach(scriptsStore, opened.device, opened.app, opened.how);
          }}
        />
      )}
    </section>
  );
}
