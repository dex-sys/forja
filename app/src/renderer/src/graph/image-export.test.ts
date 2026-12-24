import type { PictureChosen } from '@shared/picture';
import { describe, expect, it } from 'vitest';
import { ImageExport, type ImageExportDeps } from './image-export-store';
import type { PictureSource } from './picture';

const source = { kind: 'ego' } as unknown as PictureSource;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An export whose dialog, image and writing end when told to. */
function setup(chosen: PictureChosen | null = { file: 7, format: 'svg' }) {
  const saved: [number, string | Uint8Array][] = [];
  let write: (error?: Error) => void = () => undefined;
  const deps: ImageExportDeps = {
    choose: () => Promise.resolve(chosen),
    make: () => Promise.resolve({ image: '<svg>', percent: 100 }),
    save: (file, image) => {
      saved.push([file, image]);
      return new Promise((resolve, reject) => {
        write = (error) => {
          if (error) reject(error);
          else resolve();
        };
      });
    },
  };
  const made = new ImageExport(deps);
  return {
    made,
    saved,
    write: async (error?: Error) => {
      write(error);
      await settle();
    },
  };
}

describe('what is said of the image of a graph', () => {
  it('writes to the file chosen for it, once at a time', async () => {
    const { made, saved, write } = setup();
    made.on('a');
    void made.run(source, 'x');
    void made.run(source, 'x');
    await settle();
    expect(saved).toEqual([[7, '<svg>']]);
    expect(made.of('a')).toMatchObject({ failed: false });
    await write();
    expect(made.of('a')).toEqual({ about: 'a', text: 'Exported.', failed: false });
  });

  it('is said of what is on screen when it ends, not when it was asked for', async () => {
    const { made, write } = setup();
    made.on('a');
    void made.run(source, 'x');
    await settle();
    made.on('b');
    await write(new Error('You cannot write in that folder.'));
    expect(made.of('b')?.text).toContain('You cannot write in that folder.');
    expect(made.of('b')?.failed).toBe(true);
    // Another graph takes it away.
    expect(made.of('c')).toBeNull();
  });

  it('says nothing when no file was chosen', async () => {
    const { made, saved } = setup(null);
    made.on('a');
    await made.run(source, 'x');
    expect(saved).toEqual([]);
    expect(made.of('a')).toBeNull();
  });
});
