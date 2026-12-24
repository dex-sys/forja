import { PNG_MAX_PIXELS, PNG_MAX_SIDE } from '@shared/picture';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { call, fn } from './calls-fixtures';
import { buildEgo } from './ego-model';
import { buildFlow } from './flow-model';
import { loadFonts, pngSize, sceneOf, svgOf, type PictureSource } from './picture';

const HOSTILE = '</text><script>alert(1)</script>';
const RLO = '\u202e';

const ego = (name: string): PictureSource => ({
  kind: 'ego',
  drawing: buildEgo({
    nodes: [fn(name, { callers: 4, callees: 1 }), fn('b', { callers: 1, callees: 0 })],
    columns: [0, 1],
    edges: [call(0, 1, { certain: false })],
    start: 0,
  }),
});

const svg = (source: PictureSource) => svgOf(sceneOf(source));

describe('the fonts of a PNG', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('are asked for again after a failure, and once they are there never again', async () => {
    let [loads, fails] = [0, true];
    vi.stubGlobal('self', { fonts: { add: () => undefined } });
    vi.stubGlobal(
      'FontFace',
      class {
        load(): Promise<unknown> {
          loads++;
          return fails ? Promise.reject(new Error('no font')) : Promise.resolve(this);
        }
      },
    );
    await expect(loadFonts()).rejects.toThrow('no font');
    fails = false;
    await expect(loadFonts()).resolves.toBeDefined();
    const after = loads;
    await loadFonts();
    expect(loads).toBe(after);
  });
});

describe('a graph as an image', () => {
  it('writes a name that reads as markup as text', () => {
    const text = svg(ego(HOSTILE));
    expect(text).not.toContain('<script');
    expect(text).toContain('&lt;/text&gt;');
    expect(text.startsWith('<svg xmlns=')).toBe(true);
    expect(text.endsWith('</svg>\n')).toBe(true);
    expect(text).not.toMatch(/<image|<foreignObject|href=|url\(|@import/);
  });

  it('spells out what cannot be seen, and marks what is not ASCII', () => {
    const text = svg(ego(`a${RLO}b\u0430\0`));
    expect(text).not.toContain(RLO);
    expect(text).not.toContain('\0');
    expect(text).toContain('U+202E');
    expect(text).toContain('U+0000');
    expect(text).toContain('text-decoration="underline">\u0430</tspan>');
    // It is not inherited: every text says it.
    const texts = text.match(/<text [^>]*>/g) ?? [];
    expect(texts.length).toBeGreaterThan(2);
    for (const of of texts) expect(of).toContain('direction: ltr; unicode-bidi: bidi-override');
    // The PNG is painted from the scene, with nothing that escapes it after.
    const painted = JSON.stringify(sceneOf(ego(`a${RLO}b`)));
    expect(painted).not.toContain(RLO);
    expect(painted).toContain('U+202E');
  });

  it('has the whole graph: boxes, what is left of each side and dashed lines', () => {
    const text = svg(ego('a'));
    for (const word of ['>a()<', '>b()<', '>Start<', '‹ 4', 'stroke-dasharray="6 5"']) {
      expect(text).toContain(word);
    }
  });

  it('cuts a text where the screen does', () => {
    const long = 'n'.repeat(200);
    const text = svg(ego(long));
    expect(text).not.toContain(long);
    expect(text).toContain('n…<');
  });

  it('draws a flow graph with its code in the colours of the editor', () => {
    const drawing = buildFlow({
      methodId: 'La;->a()V',
      classId: 'La;',
      view: 'java',
      blocks: [
        {
          offset: 0,
          lines: [{ text: 'return "<b>";', view: 'java', start: 0 }],
          more: 0,
          exit: true,
        },
      ],
      edges: [],
      left: 0,
    } as unknown as Parameters<typeof buildFlow>[0]);
    const text = svg({ kind: 'flow', drawing });
    expect(text).toContain('>return</tspan>');
    expect(text).toContain('&lt;b&gt;');
    expect(text).toContain('>Start, End</tspan>');
  });

  it('is twice the size, or what an image can have', () => {
    expect(pngSize({ width: 800, height: 600 })).toEqual({
      scale: 2,
      width: 1600,
      height: 1200,
      percent: 100,
    });
    const wide = pngSize({ width: 20_000, height: 100 });
    expect(wide.width).toBe(PNG_MAX_SIDE);
    expect(wide.percent).toBe(40);
    const big = pngSize({ width: 10_000, height: 10_000 });
    expect(big.width * big.height).toBeLessThanOrEqual(PNG_MAX_PIXELS);
    expect(big.percent).toBe(50);
  });
});
