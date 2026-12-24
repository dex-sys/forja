// The list of versions of "About": shown, and copied for a bug report. Pure, so it is tested.
import type { AboutInfo } from '@shared/about';
import { strings } from '../strings';

const s = strings.about;

export function detailRows(info: AboutInfo): readonly (readonly [string, string])[] {
  return [
    [s.labels.forja, info.forja],
    [s.labels.engine, info.engine ?? s.notRunning],
    [s.labels.jadx, info.jadx ?? s.unknown],
    [s.labels.java, info.java ?? s.notRunning],
    [s.labels.electron, info.electron],
    [s.labels.chromium, info.chromium],
    [s.labels.node, info.node],
    [s.labels.system, info.system],
  ];
}

export function detailsText(info: AboutInfo): string {
  return detailRows(info)
    .map(([label, value]) => `${label}: ${value}`)
    .join('\n');
}
