import { app, ipcMain, type IpcMainInvokeEvent, type Session } from 'electron';
import { isTrustedSender } from './ipc-guards';
import { isAppUrl } from './navigation';

/**
 * No name is looked up and no address reached by Chromium itself. The CSP and `webRequest` do not see
 * WebRTC nor DNS prefetching: a page taken over could send out what it shows (#240). Before `ready`.
 * What Forja downloads when asked goes through Node, not through here.
 */
export function cutNetwork(devUrl: string | undefined): void {
  const dev = devUrl ? `, EXCLUDE ${new URL(devUrl).hostname}` : '';
  app.commandLine.appendSwitch('host-resolver-rules', `MAP * ~NOTFOUND${dev}`);
}

/**
 * Session-wide hardening (S1-07): every permission denied, no spellchecker (it downloads
 * dictionaries) and no network at all, except the dev server while developing. The CSP already
 * forbids connections; this is the second line, below the renderer.
 */
export function hardenSession(session: Session, devUrl: string | undefined): void {
  // First of all (S1-12, RNF-16). Creating the session starts the spellchecker, which fetches
  // the dictionary for the system language from Google's servers when the profile has none: a
  // fresh install would reach the network before any window opens. No languages: nothing to
  // load. And should it ever try, the download address has a scheme that never leaves the app.
  session.setSpellCheckerLanguages([]);
  session.setSpellCheckerDictionaryDownloadURL('forja://no-dictionaries/');
  session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.setDisplayMediaRequestHandler((_request, callback) => {
    callback({});
  });
  session.setSpellCheckerEnabled(false);
  // Forja saves its files itself, where the user says.
  session.on('will-download', (event) => {
    event.preventDefault();
  });

  const devOrigin = devUrl ? new URL(devUrl).host : undefined;
  session.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => {
      callback({ cancel: devOrigin === undefined || new URL(details.url).host !== devOrigin });
    },
  );
}

/**
 * Rules for every web contents the app ever creates: no <webview>, no new windows and no
 * navigation away from the app.
 */
export function lockDownWebContents(appUrl: string): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
    // With no proxy there is: no UDP at all. The other half is `cutNetwork`.
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const stayInApp = (event: { preventDefault: () => void }, url: string) => {
      if (!isAppUrl(url, appUrl)) event.preventDefault();
    };
    contents.on('will-navigate', stayInApp);
    contents.on('will-redirect', stayInApp);
  });
}

/**
 * Answers `channel` only for the app's own top frame and only with arguments `parse` accepts;
 * anything else is rejected before `handler` runs.
 */
export function handleFromApp<A extends unknown[]>(
  channel: string,
  appUrl: string,
  parse: (args: readonly unknown[]) => A,
  handler: (...args: A) => unknown,
): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (!isTrustedSender(event.senderFrame, appUrl)) throw new Error('Unexpected sender');
    return handler(...parse(args));
  });
}
