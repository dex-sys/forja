import type { ForjaApi } from '../../preload';

declare global {
  /** The app's version (electron.vite.config.ts). */
  const __FORJA_VERSION__: string;

  interface Window {
    readonly forja: ForjaApi;
  }
}
