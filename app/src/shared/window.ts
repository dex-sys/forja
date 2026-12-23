// What the menu bar asks of the window (S2-23): only the main process can do it.
export type ZoomCommand = 'in' | 'out' | 'reset';

export interface WindowState {
  readonly fullScreen: boolean;
  readonly canZoomIn: boolean;
  readonly canZoomOut: boolean;
}

export const WindowChannels = {
  state: 'window:state',
  zoom: 'window:zoom',
  toggleFullScreen: 'window:toggle-full-screen',
  close: 'window:close',
} as const;
