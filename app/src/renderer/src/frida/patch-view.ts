// What the patch dialog says (S5-08). Pure.
import type { PatchProblem, PatchWork } from '@shared/frida';
import { formatCount } from '../format';
import { strings } from '../strings';

const t = strings.frida;

export function problemText(why: PatchProblem, detail: string): string {
  const own: Readonly<Partial<Record<PatchProblem, string>>> = t.patch.problems;
  const shared: Readonly<Partial<Record<PatchProblem, string>>> = t.server.problems;
  return [own[why] ?? shared[why], detail].filter(Boolean).join(' ');
}

export function stepText({ step, done, total }: Extract<PatchWork, { state: 'busy' }>): string {
  const megabytes = (bytes: number) => formatCount(Math.round(bytes / 1_000_000));
  return step === 'download' && total > 0
    ? t.server.downloading(megabytes(done), megabytes(total))
    : t.patch.steps[step];
}

/** How to get what is missing, in Debian and Ubuntu. */
export function installsOf(missing: readonly string[]): string[] {
  const apt = missing.filter((name) => name !== 'objection');
  return [
    ...(missing.includes('objection') ? ['pipx install objection'] : []),
    ...(apt.length > 0 ? [`sudo apt install ${apt.join(' ')}`] : []),
  ];
}
