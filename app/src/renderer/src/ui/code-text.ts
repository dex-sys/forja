// How code is written on screen (S3-07): the size, line height and ligatures of Settings, over the
// tokens' own. The editors are told: CodeMirror keeps the height of its lines.
import { codeLineHeight, type CodeSettings } from '@shared/settings';
import { setCodeLigatures } from './ligatures';

const listeners = new Set<() => void>();

export function applyCodeText(code: CodeSettings): void {
  // Property by property: the CSP allows no style attribute.
  const { style } = document.documentElement;
  style.setProperty('--code-size', `${String(code.size)}px`);
  style.setProperty('--code-line-height', `${String(codeLineHeight(code))}px`);
  setCodeLigatures(code.ligatures);
  for (const l of listeners) l();
}

export function onCodeText(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
