// Every user-facing text of the UI lives here (RNF-09b): English, no i18n framework yet.

export const strings = {
  appName: 'Forja',
  skeletonHint: 'Opening APKs arrives with the next stories of Sprint 1.',
  shell: {
    sidebar: 'Packages and classes',
    resizeSidebar: 'Resize sidebar',
    packages: 'Packages',
    noApkOpen: 'No APK open.',
  },
  /** Names of the kinds of symbol, read by screen readers on the kind glyphs. */
  nodeKind: {
    class: 'Class',
    interface: 'Interface',
    enum: 'Enum',
    annotation: 'Annotation',
    record: 'Record',
    method: 'Method',
    field: 'Field',
  },
  engine: {
    stopped: 'Engine stopped',
    starting: 'Starting engine…',
    ready: (version: string, java: string) => `Engine ${version} · Java ${java}`,
    crashed: 'Engine stopped unexpectedly',
    crashedTitle: 'The engine stopped unexpectedly',
    exitedWithCode: (code: number) => `It exited with code ${code}.`,
    killedBySignal: (signal: string) => `It was terminated by ${signal}.`,
    incompatible: 'Engine version mismatch',
    incompatibleTitle: 'The engine does not match this version of Forja',
    unavailable: 'Engine unavailable',
    unavailableTitle: 'The engine could not start',
    restart: 'Restart engine',
    restarting: 'Restarting…',
  },
} as const;
