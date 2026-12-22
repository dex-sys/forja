// Every user-facing text of the UI lives here (RNF-09b): English, no i18n framework yet.

export const strings = {
  appName: 'Forja',
  /** Names with non-ASCII characters (S2-21). */
  odd: {
    /** The indicator beside a name. */
    tag: 'U+',
    /** Added to the name of a row or a tab for screen readers. */
    named: (name: string) => `${name}, has non-ASCII characters`,
    more: (n: number) => `and ${n} more`,
  },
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
    /** A file of the APK (S2-10). */
    reading: (fileName: string) => `Reading ${fileName}…`,
    failedFile: (fileName: string) => `${fileName} could not be read.`,
    disassembling: (className: string) => `Disassembling ${className}…`,
    slowHint: 'Large classes can take a few seconds. The rest of the app keeps working.',
    slowFileHint: 'Large files can take a few seconds. The rest of the app keeps working.',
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
  /** Global search (S2-07): Ctrl+Shift+F, in a tab of the editor. */
  search: {
    /** The tab's name. */
    tab: 'Search',
    region: 'Search the APK',
    field: 'Search for',
    placeholder: 'Text to find in names, code and resources',
    scopes: 'Search in',
    names: 'Names',
    code: 'Code',
    resources: 'Resources',
    run: 'Search',
    stop: 'Stop',
    results: 'Search results',
    starting: 'Searching…',
    searchingNames: 'Searching names…',
    searchingCode: (done: string, total: string) => `Searching code: ${done} of ${total} classes`,
    searchingResources: (done: string, total: string) =>
      `Searching resources: ${done} of ${total} files`,
    firstCode:
      'The first search in code decompiles the whole APK. The next ones are much faster.',
    matches: (n: number, formatted: string) => `${formatted} ${n === 1 ? 'match' : 'matches'}`,
    names_found: (n: number, formatted: string) => `${formatted} ${n === 1 ? 'name' : 'names'}`,
    classes: (n: number, formatted: string) => `${formatted} ${n === 1 ? 'class' : 'classes'}`,
    files: (n: number, formatted: string) => `${formatted} ${n === 1 ? 'file' : 'files'}`,
    in: (matches: string, where: string) => `${matches} in ${where}`,
    and: (a: string, b: string) => `${a} and ${b}`,
    none: 'No results.',
    stopped: 'Stopped.',
    capped: (n: string) => `Stopped at ${n} results. Narrow the query to see the rest.`,
    failedItems: (n: string) => `${n} could not be searched.`,
    failed: (error: string) => `The search failed: ${error}`,
    intro: 'Search the names, the code and the resources of this APK.',
    introHint: 'Type what to look for and press Enter.',
    noneHint:
      'Check the spelling, turn off Match case or Whole word, or search in more places.',
    moreInClass: (n: string) => `${n} more in this class`,
    moreInFile: (n: string) => `${n} more in this file`,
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
    /** The node of the APK's files, after the packages (S2-10). */
    resources: 'Resources',
    /** A member the compiler made (S2-20). */
    synthetic: 'synthetic',
    // The filter finds the APK's files too (S2-10).
    filteredLabel: (query: string) => `Classes and files matching ${query}`,
    filterLabel: 'Filter classes and files',
    filterPlaceholder: 'Filter classes and files',
    loading: 'Loading…',
    matches: (n: number, formatted: string) => (n === 1 ? '1 match' : `${formatted} matches`),
    truncated: (shown: string, total: string) =>
      `First ${shown} of ${total} matches. Type more to narrow them down.`,
    noMatches: (query: string) => `No class or file name contains “${query}”.`,
    /** Followed by the example, set in the code font. */
    noMatchesHint: 'Type a dot to match the package too, as in',
    noMatchesExample: 'okhttp3.Call',
    filterFailed: (message: string) => `Could not filter: ${message}`,
    loadFailed: (message: string) => `Could not open this branch of the tree. ${message}`,
  },
  /** A file of the APK that is not text (S2-10): its image, or a card that says what it is. */
  resource: {
    /** Its size in pixels. */
    dimensions: (width: number, height: number) => `${String(width)} × ${String(height)} px`,
    /** A small image, enlarged by a whole factor so its pixels stay sharp. */
    enlarged: (factor: number) => `Shown at ${String(factor)}×`,
    size: 'Size',
    path: 'Path',
    /** jadx restored the name R8 shortened: where the file really is in the APK. */
    apkPath: 'In the APK as',
    unknownSize: 'Unknown',
    tooLarge: (limit: string) => `Larger than ${limit}, so Forja describes it instead of opening it.`,
    dex: 'Its classes are in the tree, decompiled.',
    binary: 'Not text or an image: Forja shows what it is, not what it holds.',
    notAnImage: 'Not in a format Forja can show: PNG, JPEG, GIF, WebP or BMP.',
    undecodable: 'It looks like an image, but it could not be decoded.',
  },
  /** The kinds of file of the APK (S2-10), read on their icons and named on their cards. */
  fileType: {
    manifest: 'Android manifest',
    xml: 'XML',
    table: 'Resource table',
    image: 'Image',
    text: 'Text',
    json: 'JSON',
    dex: 'Dalvik bytecode',
    native: 'Native library',
    font: 'Font',
    archive: 'Archive',
    media: 'Audio or video',
    other: 'File',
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
