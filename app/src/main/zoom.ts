// Interface zoom (RNF-12: 80 % to 200 %). The native menu is gone, and its zoom accelerators with
// it, so the main process answers the usual shortcuts itself. Pure, so it is tested without
// Electron.
import type { WindowState, ZoomCommand } from '@shared/window';

/** Zoom factors, as in Chromium's own steps, limited to the range RNF-12 asks for. */
export const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

export type { ZoomCommand };

/** The parts of a key event the shortcuts look at (Electron's Input). */
export interface KeyInput {
  readonly type: string;
  readonly key: string;
  readonly code: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
}

/** Ctrl with `=`/`+`, `-` or `0`, on the main keys or the numeric keypad. */
export function zoomCommand(input: KeyInput): ZoomCommand | null {
  if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return null;
  if (input.key === '=' || input.key === '+' || input.code === 'NumpadAdd') return 'in';
  if (input.key === '-' || input.code === 'NumpadSubtract') return 'out';
  if (input.key === '0' || input.code === 'Numpad0') return 'reset';
  return null;
}

const EPSILON = 0.001;

/** The factor after `command`, from any current factor (also one outside the steps). */
export function nextZoomFactor(current: number, command: ZoomCommand): number {
  if (command === 'reset') return 1;
  if (command === 'in') return ZOOM_STEPS.find((step) => step > current + EPSILON) ?? 2;
  return [...ZOOM_STEPS].reverse().find((step) => step < current - EPSILON) ?? 0.8;
}

/** The one argument of the zoom channel. */
export function parseZoomArgs(args: readonly unknown[]): [ZoomCommand] {
  const [command] = args;
  if (args.length !== 1 || (command !== 'in' && command !== 'out' && command !== 'reset')) {
    throw new Error('Expected a zoom command');
  }
  return [command];
}

/** What the View menu needs to know: a step that would change nothing is disabled. */
export function windowState(factor: number, fullScreen: boolean): WindowState {
  return {
    fullScreen,
    canZoomIn: nextZoomFactor(factor, 'in') > factor + EPSILON,
    canZoomOut: nextZoomFactor(factor, 'out') < factor - EPSILON,
  };
}
