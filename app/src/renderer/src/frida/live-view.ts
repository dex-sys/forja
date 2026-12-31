// What the bar says of the session and what can be done (S5-06). Pure.
import { GADGET, type FridaApp, type FridaLive, type LiveState, type PanelDevice } from '@shared/frida';
import { strings } from '../strings';
import type { Tone } from './frida-view';
import type { ScriptItem } from './scripts-store';

const s = strings.frida.live;

/** Whether Frida can go into some app of it. */
export function canAttach(device: PanelDevice | null): boolean {
  if (device?.link !== 'ready') return false;
  const { frida } = device;
  if (frida.state === 'server' || frida.state === 'gadget') return true;
  if (frida.state !== 'none') return false;
  const { target } = frida;
  return target !== null && target.installed && target.debuggable && target.hasGadget;
}

export interface AppGroup {
  readonly name: string;
  readonly apps: readonly FridaApp[];
}

/** The app of the open APK first, then those that are running. */
export function groupsOf(apps: readonly FridaApp[], own: string | null): readonly AppGroup[] {
  const sorted = [...apps].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const isOwn = (a: FridaApp) => own !== null && (a.id === own || a.of === own);
  const others = sorted.filter((a) => !isOwn(a));
  return [
    { name: s.groups.own, apps: sorted.filter(isOwn).sort((a, b) => Number(b.id === own) - Number(a.id === own)) },
    { name: s.groups.running, apps: others.filter((a) => a.pid > 0) },
    { name: s.groups.installed, apps: others.filter((a) => a.pid === 0) },
  ].filter((g) => g.apps.length > 0);
}

/** The one the user chose while it is there, or that of the APK, or the only one. */
export function shownApp(
  apps: readonly FridaApp[],
  chosen: string | null,
  own: string | null,
): FridaApp | null {
  return (
    apps.find((a) => a.id === chosen) ??
    apps.find((a) => a.id === own) ??
    (apps.length === 1 ? (apps[0] ?? null) : null)
  );
}

export const appLabel = ({ id, pid }: FridaApp): string => {
  const name = id === GADGET ? s.gadget : id;
  return pid > 0 ? `${name} · ${s.running}` : name;
};

/** What the bar says; null if there is nothing to say. */
export function sessionSaid(session: LiveState): { readonly tone: Tone; readonly text: string } | null {
  switch (session.state) {
    case 'none':
      return null;
    case 'joining':
      return { tone: 'off', text: session.waiting ? s.waiting : s.joining };
    case 'attached':
      return { tone: 'ok', text: s.attached };
    case 'ended':
      return { tone: 'warn', text: s.ended[session.why] };
    case 'failed':
      return { tone: 'bad', text: s.failed };
  }
}

export type LoadState = 'loaded' | 'changed' | 'busy';

/** How a script is in the app; null if it is not there. */
export function loadOf(live: FridaLive, { state, draft }: ScriptItem): LoadState | null {
  const loaded = live.loaded.find((l) => l.id === state.id);
  if (!loaded) return null;
  if (loaded.busy) return 'busy';
  const same =
    draft === null &&
    'stamp' in state &&
    state.stamp.mtimeMs === loaded.stamp.mtimeMs &&
    state.stamp.size === loaded.stamp.size;
  return same ? 'loaded' : 'changed';
}
