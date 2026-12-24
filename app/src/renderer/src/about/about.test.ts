import type { AboutInfo, LicenceComponent } from '@shared/about';
import { describe, expect, it } from 'vitest';
import { detailsText } from './about-details';
import { licenceGroups, textBlocks } from './licence-list';

const info: AboutInfo = {
  forja: '1.2.3',
  engine: null,
  jadx: '1.5.6',
  java: null,
  electron: '45',
  chromium: '150',
  node: '24',
  system: 'Linux 6 x64',
};

describe('the details to copy', () => {
  it('are one line each, and say what is not running', () => {
    expect(detailsText(info).split('\n')).toEqual([
      'Forja: 1.2.3',
      'Engine: Not running',
      'jadx: 1.5.6',
      'Java: Not running',
      'Electron: 45',
      'Chromium: 150',
      'Node.js: 24',
      'System: Linux 6 x64',
    ]);
  });
});

describe('the list of licences', () => {
  const component = (name: string, group: LicenceComponent['group']): LicenceComponent => ({
    id: name,
    group,
    name,
    version: null,
    licence: group === 'jre' ? null : 'MIT',
  });
  const all = [component('react', 'app'), component('A font', 'font'), component('jadx-core', 'engine')];

  it('puts the fonts with the app and leaves out empty groups', () => {
    expect(licenceGroups(all, '').map((g) => [g.group, g.rows.map((r) => r.name)])).toEqual([
      ['app', ['react', 'A font']],
      ['engine', ['jadx-core']],
    ]);
  });

  it('filters by name or licence, whatever the case', () => {
    expect(licenceGroups(all, ' JADX ').flatMap((g) => g.rows.map((r) => r.name))).toEqual(['jadx-core']);
    expect(licenceGroups(all, 'mit')).toHaveLength(2);
    expect(licenceGroups(all, 'zzz')).toEqual([]);
  });
});

describe('the blocks of a long text', () => {
  it('hold whole lines and give the text back', () => {
    const text = `${'line\n'.repeat(100)}\nlast`;
    const blocks = textBlocks(text);
    expect(blocks).toHaveLength(3);
    expect(blocks.join('')).toBe(text);
    for (const block of blocks.slice(0, -1)) expect(block.endsWith('\n')).toBe(true);
  });
});
