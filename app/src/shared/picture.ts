// A graph saved as an image (S2-19; main ↔ renderer).

/** IPC channels of the pictures. */
export const PictureChannels = {
  choose: 'picture:choose',
  save: 'picture:save',
} as const;

export type PictureFormat = 'png' | 'svg';

/** The file the user chose for one image: its number, never its path. */
export interface PictureChosen {
  readonly file: number;
  readonly format: PictureFormat;
}

/** The most a PNG has a side, and in all: beyond, it is made at a smaller scale. */
export const PNG_MAX_SIDE = 16_000;
export const PNG_MAX_PIXELS = 100_000_000;

export const MAX_PICTURE_BYTES = 64 * 1024 * 1024;
