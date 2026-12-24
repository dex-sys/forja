// The only way text gets into an exported trace (S3-19). What is interpolated in an `html`
// template is escaped unless it is itself one: a name from the APK cannot become markup, and no
// place in export.ts has to remember it. A module of its own, so that nothing else can make an
// `Html`.
import { codeLabel } from '../ui/odd-chars';
import { plainText } from './model';

class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

export type { Html };

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Unseen characters and ASCII controls spelled out (`U+202E`), then what HTML reads escaped. */
export function esc(text: string): string {
  return (
    plainText(text)
      // eslint-disable-next-line no-control-regex -- the controls `plainText` leaves
      .replace(/[\x00-\x1f\x7f]/g, (c) => codeLabel(c.charCodeAt(0)))
      .replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c)
  );
}

type Value = string | number | Html | readonly Html[];

function write(value: Value): string {
  if (value instanceof Html) return value.text;
  if (typeof value === 'object') return value.map((v) => write(v)).join('');
  return esc(String(value));
}

export function html(parts: TemplateStringsArray, ...values: Value[]): Html {
  return new Html(
    parts.reduce((out, part, i) => out + write(values[i - 1] ?? '') + part),
  );
}
