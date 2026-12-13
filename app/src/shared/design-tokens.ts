// Design tokens (docs/design-system/tokens.json) → CSS variables, plus the WCAG contrast checks
// the file declares. One generator for the app build (a Vite plugin), the tests and the copy
// the mockups use (scripts/tokens-docs.mjs). Pure: no Node or DOM APIs.

type Group = Readonly<Record<string, string>>;

export interface ContrastCheck {
  readonly fg: string;
  readonly bg: readonly string[];
  readonly min: number;
  readonly role: string;
}

export interface DesignTokens {
  readonly meta: Group;
  readonly primitive: Readonly<Record<string, Group>>;
  readonly semantic: { readonly color: Group; readonly syntax: Group };
  readonly typography: Group;
  readonly space: Group;
  readonly size: Group;
  readonly radius: Group;
  readonly elevation: Group;
  readonly motion: Group;
  readonly contrastChecks: readonly ContrastCheck[];
}

/** Resolves a `{group.key}` reference to a primitive; other values are returned as they are. */
export function resolveToken(tokens: DesignTokens, value: string): string {
  const m = /^\{([\w-]+)\.([\w-]+)\}$/.exec(value);
  if (!m) return value;
  const resolved = tokens.primitive[m[1] ?? '']?.[m[2] ?? ''];
  if (resolved === undefined) throw new Error(`Broken token reference: ${value}`);
  return resolved;
}

const HEADER = '/* GENERATED from tokens.json (app/src/shared/design-tokens.ts): do not edit. */';

/** The CSS custom properties, with every duration set to 0 under `prefers-reduced-motion`. */
export function buildTokensCss(tokens: DesignTokens): string {
  const lines = [HEADER, ':root {'];
  const add = (prefix: string, group: Group, resolve = false) => {
    for (const [k, v] of Object.entries(group)) {
      lines.push(`  --${prefix}${k}: ${resolve ? resolveToken(tokens, v) : v};`);
    }
  };
  add('color-', tokens.semantic.color, true);
  add('syntax-', tokens.semantic.syntax, true);
  add('', tokens.typography);
  add('space-', tokens.space);
  add('size-', tokens.size);
  add('radius-', tokens.radius);
  add('elevation-', tokens.elevation);
  add('motion-', tokens.motion);
  lines.push('}', '', '@media (prefers-reduced-motion: reduce) {', '  :root {');
  for (const k of Object.keys(tokens.motion).filter((k) => k.startsWith('duration-'))) {
    lines.push(`    --motion-${k}: 0ms;`);
  }
  lines.push('  }', '}', '');
  return lines.join('\n');
}

function luminance(hex: string): number {
  const channels = (hex.replace('#', '').match(/../g) ?? []).map((h) => parseInt(h, 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two `#RRGGBB` colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ContrastResult {
  readonly fg: string;
  readonly bg: string;
  readonly role: string;
  readonly min: number;
  readonly ratio: number;
  readonly ok: boolean;
}

/** Every pair declared in `contrastChecks`, with its ratio. */
export function contrastReport(tokens: DesignTokens): ContrastResult[] {
  const color = (name: string) => {
    const [group, key] = name.includes('.') ? name.split('.') : ['color', name];
    const value =
      group === 'syntax' ? tokens.semantic.syntax[key ?? ''] : tokens.semantic.color[key ?? ''];
    if (value === undefined) throw new Error(`Unknown token: ${name}`);
    return resolveToken(tokens, value);
  };
  return tokens.contrastChecks.flatMap((check) =>
    check.bg.map((bg) => {
      const ratio = contrastRatio(color(check.fg), color(bg));
      return { fg: check.fg, bg, role: check.role, min: check.min, ratio, ok: ratio >= check.min };
    }),
  );
}
