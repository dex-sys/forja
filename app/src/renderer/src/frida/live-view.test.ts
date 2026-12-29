import { describe, expect, it } from 'vitest';
import type { FridaOnDevice, PanelDevice } from '@shared/frida';
import { appLabel, canAttach, groupsOf, loadOf, sessionSaid, shownApp } from './live-view';
import type { ScriptItem } from './scripts-store';
import { tagOf } from './scripts-view';

const device = (frida: FridaOnDevice, link: PanelDevice['link'] = 'ready'): PanelDevice => ({
  id: 'D', link, name: '', android: '', arch: '', frida,
});
const target = { id: 'a.b', installed: true, debuggable: true, gadgetFile: '', hasGadget: true };
const app = (id: string, pid = 0) => ({ id, name: '', pid });

describe('the app to attach to', () => {
  it('can be there only where Frida can go in', () => {
    expect(canAttach(null)).toBe(false);
    expect(canAttach(device({ state: 'server', version: null }))).toBe(true);
    expect(canAttach(device({ state: 'server', version: null }, 'offline'))).toBe(false);
    expect(canAttach(device({ state: 'gadget' }))).toBe(true);
    expect(canAttach(device({ state: 'none', target }))).toBe(true);
    for (const change of [{ installed: false }, { debuggable: false }, { hasGadget: false }]) {
      expect(canAttach(device({ state: 'none', target: { ...target, ...change } }))).toBe(false);
    }
    expect(canAttach(device({ state: 'none', target: null }))).toBe(false);
    expect(canAttach(device({ state: 'unknown' }))).toBe(false);
  });

  it('is the one of the APK until another is chosen', () => {
    const apps = [app('c'), app('b', 3), app('own'), app('a')];
    expect(groupsOf(apps, 'own').map((g) => [g.name, g.apps.map((a) => a.id)])).toEqual([
      ['The open APK', ['own']], ['Running', ['b']], ['Installed', ['a', 'c']],
    ]);
    expect(shownApp(apps, null, 'own')?.id).toBe('own');
    expect(shownApp(apps, 'b', 'own')?.id).toBe('b');
    expect(shownApp(apps, 'gone', null)).toBeNull();
    expect(shownApp([app('x')], null, null)?.id).toBe('x');
    expect(appLabel(app('b', 3))).toBe('b · running');
    expect(appLabel(app('re.frida.Gadget', 3))).toBe('The app with the gadget · running');
  });
});

describe('how a script is in the app', () => {
  const stamp = { mtimeMs: 1, size: 2 };
  const item: ScriptItem = {
    state: { id: '1', file: 'a.js', enabled: false, createdAt: '', text: 'x', stamp, approved: true },
    draft: null, conflict: false, failed: null,
  };
  const live = (change: object = {}) => ({
    session: { state: 'none' } as const,
    loaded: [{ id: '1', stamp, busy: false, ...change }],
  });
  it('says whether what is there is what is on screen', () => {
    expect(loadOf({ ...live(), loaded: [] }, item)).toBeNull();
    expect(loadOf(live(), item)).toBe('loaded');
    expect(loadOf(live(), { ...item, draft: 'y' })).toBe('changed');
    expect(loadOf(live({ stamp: { mtimeMs: 2, size: 2 } }), item)).toBe('changed');
    expect(loadOf(live({ busy: true }), item)).toBe('busy');
  });
  it('stands out in the list, after what has to be decided', () => {
    expect(tagOf(item)).toBe('off');
    expect(tagOf(item, 'loaded')).toBe('loaded');
    expect(tagOf(item, 'changed')).toBe('changed');
    expect(tagOf({ ...item, conflict: true }, 'loaded')).toBe('conflict');
  });
});

it('says how the session goes', () => {
  const of = { device: 'D', app: 'a.b' };
  expect(sessionSaid({ state: 'none' })).toBeNull();
  expect(sessionSaid({ state: 'attached', ...of, pid: 1 })).toEqual({ tone: 'ok', text: 'Attached' });
  expect(sessionSaid({ state: 'ended', ...of, why: 'crashed' })).toEqual({ tone: 'warn', text: 'The app crashed' });
});
