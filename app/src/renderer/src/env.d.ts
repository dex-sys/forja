import type { ForjaApi } from '../../preload';

declare global {
  interface Window {
    readonly forja: ForjaApi;
  }
}
