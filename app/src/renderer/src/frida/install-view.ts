// What the install dialog says (S5-09). Pure.
import type { InstallProblem, InstallWork, PanelDevice } from '@shared/frida';
import { strings } from '../strings';

const s = strings.frida.install;

export const installProblem = (why: InstallProblem, detail: string): string =>
  [s.problems[why], detail].filter(Boolean).join(' ');

export function installSaid(work: InstallWork): string {
  switch (work.state) {
    case 'busy':
      return s.steps[work.step];
    case 'installed':
      return s.installed;
    case 'failed':
      return [work.removed && s.removed, s.problems[work.why]].filter(Boolean).join(' ');
    default:
      return '';
  }
}

/** Which one it is, without a doubt: two may be the same model. */
export const deviceText = (device: PanelDevice): string =>
  device.name ? `${device.name} (${device.id})` : device.id;
