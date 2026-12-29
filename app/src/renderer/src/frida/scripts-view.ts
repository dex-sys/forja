// What the scripts say of themselves (S5-05). Pure.
import { isScriptFile } from '@shared/project-file';
import { strings } from '../strings';
import type { LoadState } from './live-view';
import { textOf, type Refused, type ScriptItem } from './scripts-store';

/** The hook of a method, ready to go to a script. */
export interface MadeHook {
  readonly name: string;
  readonly text: string;
  /** What a new script with it is called. */
  readonly file: string;
}

/** Whether a hook can go at its end. */
export const takesHook = (item: ScriptItem): boolean => !item.conflict && textOf(item) !== null;

export type ScriptTag = keyof typeof strings.scripts.tags;

/** What stands out of a script in the list; the most pressing one. `load`: how it is in the app. */
export function tagOf({ state, conflict }: ScriptItem, load: LoadState | null = null): ScriptTag | null {
  if (conflict) return 'conflict';
  if ('problem' in state) return state.problem === 'missing' ? 'missing' : 'wrong';
  if (!state.approved) return 'review';
  if (load === 'loaded' || load === 'changed') return load;
  return state.enabled ? null : 'off';
}

export function whyRefused({ refused, detail }: Refused): string {
  return refused === 'failed' && detail ? detail : strings.scripts.refused[refused];
}

/** `.js` may be left out. */
export const fileOf = (typed: string): string => {
  const name = typed.trim();
  return /\.js$/i.test(name) ? name.replace(/\.js$/i, '.js') : `${name}.js`;
};

const MAX_PART = 45;

/** What a new script for a hook is called: `PinCheck-isValid.js`. The names are of the APK. */
export function hookFile(className: string, method: string): string {
  const part = (text: string) => text.replace(/[^\w$-]+/g, '_').slice(0, MAX_PART);
  const simple = className.slice(Math.max(className.lastIndexOf('.'), className.lastIndexOf('$')) + 1);
  const file = `${part(simple || className)}-${part(method.replace(/^<|>$/g, ''))}.js`;
  return isScriptFile(file) ? file : 'hook.js';
}
