// Every user-facing text of the UI lives here (RNF-09b): English, no i18n framework yet.

export const strings = {
  appName: 'Forja',
  shell: {
    sidebar: 'Packages and classes',
    resizeSidebar: 'Resize sidebar',
    localOnly: 'Local only',
  },
  welcome: {
    tagline: 'Read, navigate and annotate decompiled Android apps.',
    open: 'Open APK or DEX…',
    dropHint: 'You can also drop a file anywhere in this window.',
    recent: 'Recent',
    noRecent: 'Files you open appear here.',
    remove: (name: string) => `Remove ${name} from recent files`,
    missing: 'File not found',
    classes: (n: string) => `${n} classes`,
  },
  opening: {
    title: 'Opening',
    phases: {
      reading: 'Reading the file',
      loading: 'Loading classes',
      indexing: 'Indexing',
    },
    startingEngine: 'Waiting for the engine…',
    elapsed: (t: string) => `${t} so far`,
    cancel: 'Cancel',
    cancelling: 'Stopping the engine…',
    done: 'Done',
    current: 'In progress',
    pending: 'Pending',
  },
  failure: {
    /** Followed by the file name, set in the code font (data, not the app speaking). */
    couldNotOpen: 'Forja could not open',
    engineStopped: 'The engine stopped',
    dismiss: 'Dismiss',
  },
  drop: {
    title: 'Drop to open',
    hint: 'APK, DEX, JAR, AAR and the other formats jadx reads.',
  },
  workbench: {
    classes: (n: string) => `${n} classes`,
    placeholder: 'Open a class from the tree: click it, or select it and press Enter.',
    defaultPackage: '(default package)',
  },
  /** The bar of open classes (S2-01). */
  tabs: {
    label: 'Open classes',
    /** A screen reader hears that the preview tab (italic) is reused by the next opening. */
    preview: (name: string) => `${name}, preview`,
    close: 'Close (Ctrl+W)',
    menu: {
      label: 'Tab actions',
      keepOpen: 'Keep open',
      close: 'Close',
      closeOthers: 'Close others',
    },
  },
  code: {
    /** The code view as a landmark. */
    region: 'Code',
    location: 'Location',
    history: 'History',
    back: 'Back',
    forward: 'Forward',
    /** What a screen reader calls the code of a class, and its smali (S2-09). */
    label: (className: string) => `${className}.java`,
    smaliLabel: (className: string) => `${className}.smali`,
    decompiling: (className: string) => `Decompiling ${className}…`,
    disassembling: (className: string) => `Disassembling ${className}…`,
    slowHint: 'Large classes can take a few seconds. The rest of the app keeps working.',
    failed: (className: string) => `${className} could not be decompiled.`,
    failedSmali: (className: string) => `${className} could not be disassembled.`,
    /** Java or smali (S2-09). */
    view: {
      label: 'View',
      java: 'Java',
      smali: 'Smali',
      showJava: 'Show Java',
      showSmali: 'Show smali',
    },
    retry: 'Try again',
    /** The context menu of the code (S2-02). */
    menu: {
      label: 'Code actions',
      goToDefinition: 'Go to definition',
      findUsages: 'Find usages',
      copy: 'Copy',
    },
    /** A symbol jadx left out of the code (a synthetic method, say): its class opens instead. */
    notInCode: (name: string) => `${name} is not in the decompiled code. Showing its class.`,
    /** The same, going to the smali (S2-09). */
    notInSmali: (name: string) => `${name} is not in the smali. Showing its class.`,
  },
  /** The find bar (S2-08): Ctrl+F in the code on screen. */
  find: {
    region: 'Find in the code',
    field: 'Find',
    options: 'Search options',
    matchCase: 'Match case',
    wholeWord: 'Whole word',
    regexp: 'Regular expression',
    previous: 'Previous match',
    next: 'Next match',
    close: 'Close',
    of: (current: string, total: string) => `${current} of ${total}`,
    matches: (count: number, formatted: string) =>
      `${formatted} ${count === 1 ? 'match' : 'matches'}`,
    none: 'No matches',
    invalid: 'Not a valid regex',
  },
  /** The usages panel (S2-04). */
  usages: {
    region: 'Usages',
    resize: 'Resize the usages panel',
    title: 'Usages of',
    listLabel: (name: string) => `Usages of ${name}`,
    starting: 'Looking for the classes that use it…',
    searching: (done: string, total: string) => `Searching… ${done} of ${total} classes`,
    found: (count: number, classes: number, formatted: { count: string; classes: string }) =>
      `${formatted.count} ${count === 1 ? 'usage' : 'usages'} in ${formatted.classes} ${classes === 1 ? 'class' : 'classes'}`,
    none: 'No usages found.',
    noneHint: 'jadx may have inlined a use, or the symbol is only used by code outside the APK.',
    stopped: 'Stopped.',
    notSearched: (n: string) => `${n} could not be searched.`,
    failed: (error: string) => `The search failed: ${error}`,
    stop: 'Stop',
    close: 'Close',
    /** A constant, or a class holding one: jadx's lists miss where it wrote them by name. */
    partial:
      'jadx writes constants by name where javac had copied their values, and it does not list those uses.',
    searchEverywhere: 'Search all classes',
    line: (n: number) => `Line ${String(n)}`,
  },
  /** Go to class or symbol (S2-05): Ctrl+N or Ctrl+P. */
  goTo: {
    title: 'Go to class or symbol',
    inputLabel: 'Name of a class, method or field',
    placeholder: 'Class, method or field',
    listLabel: 'Classes and members',
    /** Before any letter: what to type. Followed by the example query and what it finds. */
    hint: 'Type part of a name. Capitals stand for the start of words:',
    hintQuery: 'BAct',
    hintFinds: 'BarcodeActivity',
    none: (query: string) => `No class, method or field matches “${query}”.`,
    more: (shown: number) => `The best ${String(shown)} are shown. Type more to narrow them down.`,
    failed: (message: string) => `Could not search: ${message}`,
    /** Before the name a symbol has in the APK, when jadx renamed it. */
    inApk: 'in the APK',
    defaultPackage: '(default package)',
    choose: 'Choose',
    open: 'Open',
    close: 'Close',
  },
  tree: {
    label: 'Classes',
    /** A member the compiler made (S2-20). */
    synthetic: 'synthetic',
    filteredLabel: (query: string) => `Classes matching ${query}`,
    filterLabel: 'Filter classes',
    filterPlaceholder: 'Filter classes',
    loading: 'Loading…',
    matches: (n: number, formatted: string) =>
      n === 1 ? '1 matching class' : `${formatted} matching classes`,
    truncated: (shown: string, total: string) =>
      `First ${shown} of ${total} matching classes. Type more to narrow them down.`,
    noMatches: (query: string) => `No class name contains “${query}”.`,
    /** Followed by the example, set in the code font. */
    noMatchesHint: 'Type a dot to match the package too, as in',
    noMatchesExample: 'okhttp3.Call',
    filterFailed: (message: string) => `Could not filter: ${message}`,
    loadFailed: (message: string) => `Could not open this branch of the tree. ${message}`,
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
    constant: 'Constant',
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
