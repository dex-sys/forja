// What the Manifest says of the APK (S2-14): facts, with Android's defaults where it says nothing.
// Everything it shows of the APK is text, never markup.
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  NEWEST_TARGET,
  type ApkSummaryResult,
  type SummaryComponent,
  type SummarySetting,
} from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { formatCount } from '../format';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { NamedIn, OddName } from '../ui/OddName';
import type { SummaryStore } from './summary-store';
import styles from './SummaryPane.module.css';

const s = strings.summary;

interface SummaryPaneProps {
  readonly store: SummaryStore;
  /** Search is in front: the pane takes no focus. */
  readonly behind: boolean;
  /** Each change asks for the focus. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  readonly onOpenClass: (classId: string) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function SummaryPane({
  store,
  behind,
  focusRequest,
  history,
  onOpenClass,
  onLeave,
}: SummaryPaneProps) {
  const { status, summary, error, drawn } = useSyncExternalStore(store.subscribe, store.snapshot);
  const region = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    store.run();
  }, [store]);

  const onFocusAsked = useEffectEvent(() => {
    const el = region.current;
    if (!el) return;
    const back = store.opened;
    store.keepOpened(null);
    el.scrollTop = store.scroll;
    // Back from a class: to the button it was opened with.
    const opened =
      back === null
        ? null
        : el.querySelector<HTMLElement>(`[data-component="${String(back)}"]`);
    (opened ?? el).focus({ preventScroll: true });
  });
  useLayoutEffect(() => {
    if (!behind) onFocusAsked();
  }, [focusRequest, behind]);

  // "Show more" and "Try again" may go when pressed: the focus stays in the pane.
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    const el = region.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [status, drawn]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onLeave();
  };

  const why = summary && summary.status in s.without ? summary.status : null;
  return (
    <div className={cx(styles.pane)} onKeyDown={onKeyDown}>
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
      </div>
      <section
        ref={region}
        className={cx(styles.scroll)}
        aria-label={s.region}
        aria-busy={status === 'loading'}
        // It scrolls with the keys, and may hold nothing that takes the focus.
        tabIndex={0}
        onScroll={(e) => {
          store.keepScroll(e.currentTarget.scrollTop);
        }}
      >
        {(status === 'idle' || status === 'loading') && (
          <p className={cx(styles.empty)} role="status">
            {s.reading}
          </p>
        )}
        {status === 'failed' && (
          <div className={cx(styles.notice)} role="alert">
            <span>{error === null ? s.unfinished : s.failed(error)}</span>
            <Button
              onPress={() => {
                pressed.current = true;
                store.retry();
              }}
            >
              {s.again}
            </Button>
          </div>
        )}
        {status === 'done' && why && (
          <p className={cx(styles.empty)}>{s.without[why as keyof typeof s.without]}</p>
        )}
        {status === 'done' && summary && !why && (
          <>
            {summary.status === 'partial' && (
              <p className={cx(styles.notice)} role="note">
                {s.partial}
              </p>
            )}
            {summary.odd && (
              <p className={cx(styles.notice)} role="note">
                {s.odd}
              </p>
            )}
            <App summary={summary} />
            <Settings summary={summary} />
            <List
              title={s.components}
              total={summary.components.length}
              left={summary.componentsLeft}
              drawn={drawn.components}
              none={summary.status === 'partial' ? s.notFound : s.noComponents}
              onMore={() => {
                pressed.current = true;
                store.more('components');
              }}
            >
              {summary.components.slice(0, drawn.components).map((c, i) => (
                <Component
                  key={i}
                  component={c}
                  index={i}
                  target={summary.target}
                  onOpen={(classId) => {
                    store.keepOpened(i);
                    onOpenClass(classId);
                  }}
                />
              ))}
            </List>
            <List
              title={s.permissions}
              total={summary.permissions.length}
              left={summary.permissionsLeft}
              drawn={drawn.permissions}
              none={summary.status === 'partial' ? s.notFound : s.noPermissions}
              onMore={() => {
                pressed.current = true;
                store.more('permissions');
              }}
            >
              {summary.permissions.slice(0, drawn.permissions).map((p, i) => (
                <li key={i} className={cx(styles.item)}>
                  <span className={cx(styles.name)}>
                    <OddName text={p.name} />
                  </span>
                  {p.minSdk != null && (
                    <span className={cx(styles.fact)}>{s.minSdkOf(p.minSdk)}</span>
                  )}
                  {p.maxSdk != null && (
                    <span className={cx(styles.fact)}>
                      <NamedIn sentence={s.maxSdk(p.maxSdk)} name={p.maxSdk} />
                    </span>
                  )}
                </li>
              ))}
            </List>
          </>
        )}
      </section>
    </div>
  );
}

function Fact({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <div className={cx(styles.pair)}>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function App({ summary }: { readonly summary: ApkSummaryResult }) {
  const facts = [
    [s.package, summary.packageName],
    [s.versionName, summary.versionName],
    [s.versionCode, summary.versionCode],
    [s.minSdk, summary.minSdk],
    [s.targetSdk, summary.targetSdk],
  ] as const;
  return (
    <>
      <h2 className={cx(styles.title)}>{s.app}</h2>
      <dl className={cx(styles.facts)}>
        {facts.map(([name, value]) => (
          <Fact key={name} name={name}>
            {value == null ? (
              <span className={cx(styles.absent)}>
                {summary.status === 'partial' ? s.notFound : s.notDeclared}
              </span>
            ) : (
              <span className={cx(styles.value)}>
                <OddName text={value} />
              </span>
            )}
          </Fact>
        ))}
      </dl>
    </>
  );
}

function Settings({ summary }: { readonly summary: ApkSummaryResult }) {
  const { target, networkSecurityConfig: config } = summary;
  const say = (setting: SummarySetting | null | undefined): ReactNode => {
    if (!setting) return s.notFound;
    const { value, declared } = setting;
    const said = value === 'true' ? s.yes : value === 'false' ? s.no : null;
    // A reference to a resource: its value depends on the device.
    if (said === null) return <NamedIn sentence={s.dependsOn(value)} name={value} />;
    if (declared) return s.declared(said);
    if (target === 0) return s.byDefaultAny(said);
    return target >= NEWEST_TARGET ? s.byDefaultNewest(said) : s.byDefault(said, target);
  };
  return (
    <>
      <h2 className={cx(styles.title)}>{s.settings}</h2>
      <dl className={cx(styles.facts)}>
        <Fact name={s.debuggable}>{say(summary.debuggable)}</Fact>
        <Fact name={s.allowBackup}>{say(summary.allowBackup)}</Fact>
        <Fact name={s.cleartext}>
          {say(summary.cleartext)}
          {config != null && (
            <span className={cx(styles.fact)}>
              <NamedIn sentence={s.networkConfig(config)} name={config} />
            </span>
          )}
        </Fact>
      </dl>
    </>
  );
}

function List({
  title,
  total,
  left,
  drawn,
  none,
  onMore,
  children,
}: {
  readonly title: string;
  /** Those that came. */
  readonly total: number;
  /** Those the engine left out. */
  readonly left: number;
  readonly drawn: number;
  readonly none: string;
  readonly onMore: () => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      <h2 className={cx(styles.title)}>
        {title} <span className={cx(styles.count)}>{formatCount(total + left)}</span>
      </h2>
      {total === 0 ? (
        <p className={cx(styles.empty)}>{none}</p>
      ) : (
        <ul className={cx(styles.list)} aria-label={title}>
          {children}
        </ul>
      )}
      {drawn < total && (
        <div className={cx(styles.more)}>
          <Button onPress={onMore}>{s.more(formatCount(total - drawn))}</Button>
        </div>
      )}
      {left > 0 && drawn >= total && <p className={cx(styles.empty)}>{s.left(formatCount(left))}</p>}
    </>
  );
}

function Component({
  component: c,
  index,
  target,
  onOpen,
}: {
  readonly component: SummaryComponent;
  readonly index: number;
  /** The API level of the app. */
  readonly target: number;
  readonly onOpen: (classId: string) => void;
}) {
  const alias = c.kind === 'activity-alias';
  /** The class it runs: a button if the APK has it. */
  const classOf = (name: string) => {
    const { classId } = c;
    return classId == null ? (
      <>
        <span className={cx(styles.name)}>
          <OddName text={name} />
        </span>{' '}
        <span className={cx(styles.absent)}>{s.absent}</span>
      </>
    ) : (
      <button
        type="button"
        className={cx(styles.link)}
        data-component={index}
        onClick={() => {
          onOpen(classId);
        }}
      >
        <OddName text={name} />
      </button>
    );
  };
  const permission = (say: (name: string) => string, name: string | null | undefined, no: string) =>
    name == null ? no : <NamedIn sentence={say(name)} name={name} />;
  return (
    <li className={cx(styles.item)}>
      <span className={cx(styles.head)}>
        <span className={cx(styles.kind)}>{s.kinds[c.kind]}</span>
        {c.name === '' ? (
          <span className={cx(styles.absent)}>{s.noName}</span>
        ) : alias ? (
          <span className={cx(styles.name)}>
            <OddName text={c.name} />
          </span>
        ) : (
          classOf(c.name)
        )}
      </span>
      {alias && (
        <span className={cx(styles.fact)}>
          {c.target ? (
            <>
              {s.opens} {classOf(c.target)}
            </>
          ) : (
            s.opensNothing
          )}
        </span>
      )}
      <span className={cx(styles.fact)}>
        {c.why === 'unknown' && c.exported == null ? (
          s.exportedByTarget
        ) : c.why === 'unknown' ? (
          <NamedIn sentence={s.exportedDependsOn(c.exported ?? '')} name={c.exported ?? ''} />
        ) : c.why === 'filter' && target >= 31 ? (
          s.why.filterFrom31
        ) : (
          s.why[c.why]
        )}
      </span>
      {c.readPermission != null || c.writePermission != null ? (
        <>
          <span className={cx(styles.fact)}>
            {permission(s.toRead, c.readPermission, s.noneToRead)}
          </span>
          <span className={cx(styles.fact)}>
            {permission(s.toWrite, c.writePermission, s.noneToWrite)}
          </span>
        </>
      ) : (
        <span className={cx(styles.fact)}>
          {permission(s.permission, c.permission, s.noPermission)}
        </span>
      )}
      {c.enabled != null && (
        <span className={cx(styles.fact)}>
          {c.enabled === 'false' ? (
            s.disabled
          ) : (
            <NamedIn sentence={s.enabled(c.enabled)} name={c.enabled} />
          )}
        </span>
      )}
    </li>
  );
}
