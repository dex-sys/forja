// What the Frida panel says in each state (ADR-0008), and what can be done. Pure.
import type { DeviceServer, FridaPanelState, FridaStatus, PanelDevice, ServerAction } from '@shared/frida';
import { formatCount } from '../format';
import { strings } from '../strings';

const s = strings.frida.states;

export type Tone = 'ok' | 'warn' | 'bad' | 'off';

export interface FridaCard {
  readonly tone: Tone;
  readonly title: string;
  readonly text: string;
  /** Something to copy, and what it is. */
  readonly copy?: { readonly what: 'command' | 'path'; readonly text: string };
  /** It is on its way: there is nothing to check again. */
  readonly busy?: boolean;
}

/** The device on screen: the chosen one while it is there, else the first that can be used. */
export function shownDevice(
  devices: readonly PanelDevice[],
  chosen: string | null,
): PanelDevice | null {
  return (
    devices.find((d) => d.id === chosen) ??
    devices.find((d) => d.link === 'ready') ??
    devices[0] ??
    null
  );
}

const command = (text: string) => ({ what: 'command', text }) as const;

/** What is missing, in the order it has to be solved in. */
export function cardOf(panel: FridaPanelState, device: PanelDevice | null): FridaCard {
  return computerCard(panel.computer) ?? adbCard(panel, device) ?? deviceCard(panel, device);
}

function computerCard(status: FridaStatus): FridaCard | null {
  switch (status.state) {
    case 'ready':
      return null;
    case 'stopped':
    case 'starting':
      return { tone: 'off', ...s.starting, busy: true };
    case 'crashed':
      return { tone: 'bad', ...s.crashed };
    case 'unavailable':
      if (status.reason === 'missing') {
        return { tone: 'bad', title: s.missing.title, text: s.missing.text, copy: command(s.missing.command) };
      }
      if (status.reason === 'old') {
        return { tone: 'bad', title: s.old.title, text: status.message, copy: command(s.old.command) };
      }
      return { tone: 'bad', title: s.broken.title, text: status.message };
  }
}

function adbCard({ adb }: FridaPanelState, device: PanelDevice | null): FridaCard | null {
  switch (adb.state) {
    case 'missing':
      return { tone: 'bad', title: s.noAdb.title, text: s.noAdb.text, copy: command(s.noAdb.command) };
    case 'failed':
      return { tone: 'bad', title: s.adbFailed.title, text: adb.message };
    case 'starting':
      return { tone: 'off', ...s.looking, busy: true };
    case 'ready':
      return device ? null : { tone: 'off', ...s.noDevice };
  }
}

function deviceCard({ computer, servers }: FridaPanelState, device: PanelDevice | null): FridaCard {
  if (!device) return { tone: 'off', ...s.noDevice };
  switch (device.link) {
    case 'unauthorized':
      return { tone: 'warn', ...s.unauthorized };
    case 'forbidden':
      return { tone: 'warn', title: s.forbidden.title, text: s.forbidden.text, copy: command(s.forbidden.command) };
    case 'offline':
      return { tone: 'warn', ...s.offline };
    case 'ready':
      break;
  }
  const { frida } = device;
  switch (frida.state) {
    case 'unknown':
      return { tone: 'off', ...s.asking, busy: true };
    case 'server':
      return {
        tone: 'ok',
        ...s.server,
        text: strings.frida.serverText(
          frida.version,
          // Also while it starts or stops: it is there already, or still.
          servers.some((v) => v.id === device.id && (v.own.state === 'on' || v.own.state === 'busy')),
        ),
      };
    case 'other-version': {
      const here = computer.state === 'ready' ? computer.info.frida : '';
      return { tone: 'bad', ...s.otherVersion, text: strings.frida.otherText(here, frida.version) };
    }
    case 'gadget':
      return { tone: 'ok', ...s.gadget };
    case 'failed':
      return { tone: 'bad', ...s.failed, text: frida.message };
    case 'none': {
      const { target } = frida;
      if (!target?.installed || !target.debuggable) return { tone: 'off', ...s.none };
      return target.hasGadget
        ? { tone: 'ok', ...s.debuggable, text: strings.frida.debuggableText(target.id) }
        : {
            tone: 'warn',
            ...s.noGadget,
            text: strings.frida.noGadgetText(target.id),
            copy: { what: 'path', text: target.gadgetFile },
          };
    }
  }
}

export interface ServerPart {
  readonly text: string;
  readonly wrong: boolean;
  readonly actions: readonly { readonly action: ServerAction; readonly label: string; readonly first: boolean }[];
}

const megabytes = (bytes: number): string => formatCount(Math.round(bytes / 1_000_000));

/** The server that Forja can start in a device (S5-07); null where there is nothing to do with it. */
export function serverPart(server: DeviceServer | undefined, device: PanelDevice | null): ServerPart | null {
  if (!server || device?.link !== 'ready') return null;
  const t = strings.frida.server;
  const { own, file, offer } = server;
  if (own.state === 'busy') {
    const text =
      own.step === 'download' && own.total > 0
        ? t.downloading(megabytes(own.done), megabytes(own.total))
        : t.steps[own.step];
    const cancel = { action: 'stop', label: t.cancel, first: false } as const;
    return { text, wrong: false, actions: own.step === 'stop' ? [] : [cancel] };
  }
  if (own.state === 'on') {
    return { text: '', wrong: false, actions: [{ action: 'stop', label: t.stop, first: false }] };
  }
  // With another there, or the gadget, there is nothing to start.
  if (device.frida.state !== 'none') return null;
  const actions: ServerPart['actions'] = [
    ...(file ? [{ action: 'start', label: t.start, first: true } as const] : []),
    ...(!file && offer ? [{ action: 'download', label: t.download(offer.megabytes), first: true } as const] : []),
    { action: 'choose', label: file ? t.chooseOther : t.choose, first: false },
  ];
  if (own.state === 'failed') {
    const { why, detail } = own;
    return { text: [t.problems[why], detail].filter(Boolean).join(' '), wrong: true, actions };
  }
  if (file) return { text: t.has(file.version), wrong: false, actions };
  return { text: offer ? t.offer(offer.version, offer.arch, offer.megabytes) : t.needs, wrong: false, actions };
}

/** The facts of the panel: what this computer and the device have. */
export function factsOf(
  { computer }: FridaPanelState,
  device: PanelDevice | null,
): readonly (readonly [string, string])[] {
  const t = strings.frida;
  const facts: (readonly [string, string])[] = [];
  if (computer.state === 'ready') {
    const { frida, python } = computer.info;
    facts.push([t.here, t.hereVersion(frida, python)]);
  }
  if (device?.link !== 'ready') return facts;
  const { frida } = device;
  if (frida.state !== 'unknown') {
    facts.push([
      t.there,
      frida.state === 'server' || frida.state === 'other-version'
        ? (frida.version ?? t.unknown)
        : frida.state === 'gadget'
          ? t.inApp
          : frida.state === 'none'
            ? t.notRunning
            : t.unknown,
    ]);
  }
  if (device.name) facts.push([t.model, device.name]);
  if (device.android) facts.push([t.android, device.android]);
  if (device.arch) facts.push([t.arch, device.arch]);
  facts.push([t.serial, device.id]);
  return facts;
}

/** The devices in the list of them: two that look the same also say their serial. */
export function deviceLabels(devices: readonly PanelDevice[]): string[] {
  const labels = devices.map(labelOf);
  return labels.map((label, i) =>
    labels.indexOf(label) === labels.lastIndexOf(label) ? label : `${label} · ${devices[i]?.id ?? ''}`,
  );
}

function labelOf(device: PanelDevice): string {
  const t = strings.frida;
  const name = device.name || t.unnamed(device.id);
  const more = [device.android && `Android ${device.android}`, device.arch, t.links[device.link]];
  return [name, ...more].filter(Boolean).join(' · ');
}
