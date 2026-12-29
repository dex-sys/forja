import { describe, expect, it } from 'vitest';
import type { DeviceServer, FridaPanelState, OwnServer, PanelDevice } from '@shared/frida';
import { cardOf, serverPart } from './frida-view';

const device = (frida: PanelDevice['frida'] = { state: 'none', target: null }): PanelDevice => ({
  id: 'P',
  link: 'ready',
  name: 'Pixel 9',
  android: '14',
  arch: 'arm64-v8a',
  frida,
});
const server = (own: OwnServer, more: Partial<DeviceServer> = {}): DeviceServer => ({
  id: 'P',
  file: null,
  offer: { version: '17.31.1', arch: 'arm64', megabytes: 25 },
  own,
  ...more,
});
const actions = (part: ReturnType<typeof serverPart>) => part?.actions.map((a) => a.action);

describe('the server that Forja starts', () => {
  it('is offered for what there is: a download, a file, or only choosing one', () => {
    const off = { state: 'off' } as const;
    expect(actions(serverPart(server(off), device()))).toEqual(['download', 'choose']);
    expect(actions(serverPart(server(off, { file: { version: null } }), device()))).toEqual(['start', 'choose']);
    expect(actions(serverPart(server(off, { offer: null }), device()))).toEqual(['choose']);
  });

  it('is not offered where Frida is already, nor in a phone that is not ready', () => {
    const off = server({ state: 'off' });
    expect(serverPart(off, device({ state: 'server', version: '17.31.1' }))).toBeNull();
    expect(serverPart(off, device({ state: 'gadget' }))).toBeNull();
    expect(serverPart(off, { ...device(), link: 'offline' })).toBeNull();
    expect(serverPart(undefined, device())).toBeNull();
  });

  it('says how far the download is, and can be cancelled', () => {
    const at = (done: number, total: number) =>
      serverPart(server({ state: 'busy', step: 'download', done, total }), device());
    expect(at(0, 0)?.text).toBe('Asking github.com…');
    expect(at(12_400_000, 25_000_000)?.text).toBe('Downloading: 12 of 25 MB.');
    expect(actions(at(0, 0))).toEqual(['stop']);
  });

  it('says why it failed, with what it said, and goes on offering', () => {
    const failed = server({ state: 'failed', why: 'network', detail: 'HTTP 503' });
    expect(serverPart(failed, device())).toMatchObject({
      text: 'github.com could not be reached. Without network, choose a file that you have. HTTP 503',
      wrong: true,
    });
    expect(actions(serverPart(failed, device()))).toEqual(['download', 'choose']);
  });

  it('says whose the running one is', () => {
    const there = device({ state: 'server', version: '17.31.1' });
    const panel = (servers: DeviceServer[]) =>
      ({
        computer: { state: 'ready', info: { frida: '17.31.1', python: '3.13.5', java: true } },
        adb: { state: 'ready' },
        devices: [there],
        servers,
        checking: false,
      }) as unknown as FridaPanelState;
    expect(cardOf(panel([server({ state: 'on', version: '17.31.1' })]), there).text).toMatch(/Forja started it/);
    expect(cardOf(panel([server({ state: 'off' })]), there).text).toMatch(/Forja did not start it/);
    const stopping = server({ state: 'busy', step: 'stop', done: 0, total: 0 });
    expect(cardOf(panel([stopping]), there).text).toMatch(/Forja started it/);
    expect(serverPart(stopping, there)).toEqual({ text: 'Stopping it…', wrong: false, actions: [] });
    expect(cardOf(panel([server({ state: 'on', version: '17.31.1' }, { id: 'Q' })]), there).text).toMatch(/did not/);
  });
});
