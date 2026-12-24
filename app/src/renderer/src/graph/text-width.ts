// How wide a text is drawn in the code font, told without measuring it: in a worker there is
// nothing to measure with.

/** Characters that take the room of two: an obfuscated APK may be named in Chinese. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;

export const cellsOf = (char: string): number => (WIDE.test(char) ? 2 : 1);

/** The width of what `spelled` gives, at `each` pixels a character. */
export const widthOf = (text: string, each: number): number =>
  Array.from(text).reduce((n, char) => n + cellsOf(char), 0) * each;
