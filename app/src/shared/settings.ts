// The settings of this computer (S3-07, RF-51): one file in the profile, for the whole app. Pure:
// what they are, their defaults and what of a file is taken for them.

import { COMMENTS_LEVELS, type CommentsLevel, type JadxOptions } from './protocol';

export const SettingsChannels = {
  get: 'settings:get',
  set: 'settings:set',
  clearSearched: 'settings:clear-searched',
} as const;

export const CODE_SIZE = { min: 11, max: 24, initial: 14 } as const;

/** Lines of code, in times the font size. Normal at 14 px is the 22 px of the design. */
export const LINE_SPACING = { compact: 1.35, normal: 1.57, relaxed: 1.8 } as const;
export type LineSpacing = keyof typeof LINE_SPACING;

export interface CodeSettings {
  /** In pixels. */
  readonly size: number;
  readonly spacing: LineSpacing;
  readonly ligatures: boolean;
}

/** The memory the engine may be given, in GB: those that fit in this computer. */
export const MEMORY_GB: readonly number[] = [1, 2, 4, 6, 8, 12, 16];

export interface Settings {
  readonly code: CodeSettings;
  readonly jadx: JadxOptions;
  /** The engine's memory; `null`, what Forja works out for this computer. */
  readonly memoryGb: number | null;
  /** Whether the code searched is kept on disk for the next session (S3-08). */
  readonly keepSearched: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  code: { size: CODE_SIZE.initial, spacing: 'normal', ligatures: false },
  // As the engine has them by itself.
  jadx: { deobfuscation: false, commentsLevel: 'info', showInconsistentCode: true },
  memoryGb: null,
  keepSearched: true,
};

/** The settings and what the dialog says around them. */
export interface SettingsView {
  readonly settings: Settings;
  /** The choices this computer has room for. */
  readonly memoryGb: readonly number[];
  /** What "Automatic" is here. */
  readonly automaticMb: number;
  /** The name of the open APK, if it was opened with other jadx options or memory than these. */
  readonly reopen: string | null;
  /** The code searched that is on disk (S3-08), of every APK, and where. */
  readonly searched: {
    readonly bytes: number;
    readonly folder: string;
    /** Why the last clearing did not delete everything. */
    readonly problem: string | null;
  };
  /** Why the last change is not in the file: it holds until Forja closes. */
  readonly problem: string | null;
}

/** Whether an APK opened with one set of options looks as with the other. */
export function sameJadx(a: JadxOptions, b: JadxOptions): boolean {
  return (
    a.deobfuscation === b.deobfuscation &&
    a.commentsLevel === b.commentsLevel &&
    a.showInconsistentCode === b.showInconsistentCode
  );
}

/** The height of a line of code, whole pixels: half ones would blur every other line. */
export function codeLineHeight({ size, spacing }: CodeSettings): number {
  return Math.round(size * LINE_SPACING[spacing]);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isSize = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= CODE_SIZE.min && v <= CODE_SIZE.max;
const isSpacing = (v: unknown): v is LineSpacing =>
  typeof v === 'string' && Object.hasOwn(LINE_SPACING, v);
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isLevel = (v: unknown): v is CommentsLevel =>
  (COMMENTS_LEVELS as readonly unknown[]).includes(v);
const isMemory = (v: unknown): v is number | null =>
  v === null || (typeof v === 'number' && MEMORY_GB.includes(v));

/**
 * The known settings of `value`, one by one: a bad one falls back to its default alone, and what is
 * not known is dropped. `refuse`: what the window sends, where a bad one is a fault, throws.
 */
export function parseSettings(value: unknown, refuse = false): Settings {
  const take = <T>(from: unknown, key: string, valid: (v: unknown) => v is T, initial: T): T => {
    const found = isObject(from) && Object.hasOwn(from, key) ? from[key] : undefined;
    if (valid(found)) return found;
    if (refuse) throw new Error(`Not a valid setting: ${key}`);
    return initial;
  };
  const initial = DEFAULT_SETTINGS;
  const part = (key: string) =>
    isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  const code = part('code');
  const jadx = part('jadx');
  return {
    code: {
      size: take(code, 'size', isSize, initial.code.size),
      spacing: take(code, 'spacing', isSpacing, initial.code.spacing),
      ligatures: take(code, 'ligatures', isBoolean, initial.code.ligatures),
    },
    jadx: {
      deobfuscation: take(jadx, 'deobfuscation', isBoolean, initial.jadx.deobfuscation),
      commentsLevel: take(jadx, 'commentsLevel', isLevel, initial.jadx.commentsLevel),
      showInconsistentCode: take(
        jadx,
        'showInconsistentCode',
        isBoolean,
        initial.jadx.showInconsistentCode,
      ),
    },
    memoryGb: take(value, 'memoryGb', isMemory, initial.memoryGb),
    keepSearched: take(value, 'keepSearched', isBoolean, initial.keepSearched),
  };
}
