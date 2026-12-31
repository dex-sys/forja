// The right of the bar of the Frida tab (S5-06): the app, and the session in it.
import { useSyncExternalStore } from 'react';
import type { AttachHow, PanelDevice } from '@shared/frida';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { StatusDot, StatusItem, StatusText } from '../ui/StatusBar';
import { cx } from '../ui/cx';
import type { LiveStore } from './live-store';
import { appLabel, canAttach, groupsOf, sessionSaid, shownApp } from './live-view';
import type { ScriptsStore } from './scripts-store';
import styles from './FridaPane.module.css';

const s = strings.frida.live;

interface SessionBarProps {
  readonly store: LiveStore;
  readonly scripts: ScriptsStore;
  readonly device: PanelDevice | null;
}

export function SessionBar({ store, scripts, device }: SessionBarProps) {
  const { live, apps, own, chosen } = useSyncExternalStore(store.subscribe, store.snapshot);
  const { session } = live;
  const inside = session.state === 'joining' || session.state === 'attached';
  const can = canAttach(device);
  if (!can && session.state === 'none') return null;
  const app = inside ? null : shownApp(apps, chosen, own);
  const said = sessionSaid(session);
  const again =
    session.state === 'ended' && session.device === device?.id && session.app === app?.id;
  const attach = (how: AttachHow) => {
    if (device && app) void store.attach(scripts, device.id, app.id, how);
  };
  const refresh = () => void store.refreshApps();
  return (
    <>
      <span className={cx(styles.grow)} />
      <select
        className={cx(styles.device, styles.app)}
        aria-label={s.app}
        value={inside ? session.app : (app?.id ?? '')}
        disabled={inside || !can || apps.length === 0}
        // One may have been opened meanwhile.
        onPointerEnter={inside ? undefined : refresh}
        onFocus={inside ? undefined : refresh}
        onChange={(e) => {
          store.chooseApp(e.target.value);
        }}
      >
        {inside ? (
          <option value={session.app}>{appLabel({ id: session.app, name: '', pid: 0 })}</option>
        ) : (
          <>
            {!app && <option value="">{apps.length === 0 ? s.noApps : s.choose}</option>}
            {groupsOf(apps, own).map(({ name, apps: some }) => (
              <optgroup key={name} label={name}>
                {some.map((a) => (
                  <option key={a.id} value={a.id}>
                    {appLabel(a)}
                  </option>
                ))}
              </optgroup>
            ))}
          </>
        )}
      </select>
      <span className={cx(styles.state)} role="status">
        {said && (
          <>
            <span className={cx(styles.dot)} data-tone={said.tone} aria-hidden="true" />
            {said.text}
          </>
        )}
      </span>
      {inside ? (
        <Button
          onPress={() => {
            store.detach();
          }}
        >
          {session.state === 'joining' ? s.cancel : s.detach}
        </Button>
      ) : again ? (
        <Button
          variant="primary"
          onPress={() => {
            attach('any');
          }}
        >
          {s.again}
        </Button>
      ) : app?.pid === 0 ? (
        <Button
          onPress={() => {
            attach('open');
          }}
        >
          {app.of === undefined ? s.open : s.wait}
        </Button>
      ) : (
        app && (
          <>
            <Button
              onPress={() => {
                attach('attach');
              }}
            >
              {s.attach}
            </Button>
            {canRestart(device) && (
              <Button
                onPress={() => {
                  attach('open');
                }}
              >
                {app.of === undefined ? s.restart : s.closeAndWait}
              </Button>
            )}
          </>
        )
      )}
    </>
  );
}

/** The app with the gadget is opened by the user: Frida cannot. */
const canRestart = (device: PanelDevice | null): boolean => device?.frida.state !== 'gadget';

/** For the status bar: it is seen from any tab. */
export function SessionSaid({ store }: { readonly store: LiveStore }) {
  const { live } = useSyncExternalStore(store.subscribe, store.snapshot);
  if (live.session.state !== 'attached') return null;
  return (
    <StatusItem long>
      <StatusDot tone="ok" />
      <StatusText>{s.status(live.session.app)}</StatusText>
    </StatusItem>
  );
}
