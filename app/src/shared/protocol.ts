// Protocol between the app and the engine. Mirrors engine/protocol (forja.protocol);
// protocol-mirror.test.ts checks that both sides agree.

export interface ProtocolVersion {
  readonly major: number;
  readonly minor: number;
}

/** The version this app speaks. Must match ProtocolVersion.CURRENT in the engine. */
export const PROTOCOL_VERSION: ProtocolVersion = { major: 0, minor: 30 };

const FORMAT = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;

/** Parses `MAJOR.MINOR`; throws `RangeError` if the format is invalid. */
export function parseProtocolVersion(text: string): ProtocolVersion {
  const m = FORMAT.exec(text);
  if (!m) throw new RangeError(`Invalid protocol version: '${text}'`);
  return { major: Number(m[1]), minor: Number(m[2]) };
}

export function formatProtocolVersion(v: ProtocolVersion): string {
  return `${v.major}.${v.minor}`;
}

/** Two endpoints are compatible when they share the major version. */
export function isCompatible(a: ProtocolVersion, b: ProtocolVersion): boolean {
  return a.major === b.major;
}

/** JSON-RPC method and notification names (forja.protocol.Methods). */
export const Methods = {
  initialize: 'initialize',
  shutdown: 'shutdown',
  exit: 'exit',
  progress: '$/progress',
  cancelRequest: '$/cancelRequest',
  projectOpen: 'project/open',
  projectClose: 'project/close',
  treeChildren: 'tree/children',
  treeFilter: 'tree/filter',
  classCode: 'class/code',
  classSmali: 'class/smali',
  resourceContent: 'resource/content',
  resourceStrings: 'resource/strings',
  apkSummary: 'apk/summary',
  hermesContent: 'hermes/content',
  nodeUsages: 'node/usages',
  nodeUsagesIn: 'node/usagesIn',
  symbolsSearch: 'symbols/search',
  searchNames: 'search/names',
  searchText: 'search/text',
  traceStart: 'trace/start',
  traceMore: 'trace/more',
  traceClose: 'trace/close',
  tracePlace: 'trace/place',
  traceExpand: 'trace/expand',
  methodCfg: 'method/cfg',
  classCalls: 'class/calls',
  noteAnchor: 'note/anchor',
  notePlaces: 'note/places',
  nodeDescribe: 'node/describe',
  nodeRename: 'node/rename',
  renamesSet: 'renames/set',
  renamesCheck: 'renames/check',
  methodCalls: 'method/calls',
  methodSignature: 'method/signature',
  textCharacters: 'text/characters',
} as const;

/** JSON-RPC error codes (forja.protocol.ErrorCodes). */
export const ErrorCodes = {
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  ServerNotInitialized: -32002,
  ProtocolMismatch: -32010,
  ProjectNotOpen: -32011,
  NodeNotFound: -32012,
  InputUnreadable: -32013,
  TraceNotFound: -32014,
  NoCode: -32015,
  ProjectBusy: -32016,
  RequestCancelled: -32800,
} as const;

export interface ClientInfo {
  readonly name: string;
  readonly version: string;
}

export interface InitializeParams {
  readonly protocolVersion: string;
  readonly client?: ClientInfo;
}

export interface EngineInfo {
  readonly version: string;
  readonly javaVersion: string;
  readonly pid: number;
}

export interface InitializeResult {
  readonly protocolVersion: string;
  readonly engine: EngineInfo;
}

export interface WorkDoneProgress {
  readonly kind: 'begin' | 'report' | 'end';
  readonly title?: string;
  readonly message?: string;
  readonly percentage?: number;
}

export interface ProgressParams {
  readonly token: string;
  readonly value: WorkDoneProgress;
}

/** Kinds of tree nodes and code annotations (forja.protocol.NodeKind). */
export const NodeKind = {
  package: 'package',
  class: 'class',
  interface: 'interface',
  enum: 'enum',
  annotation: 'annotation',
  record: 'record',
  method: 'method',
  field: 'field',
  /** A static final field (its id is a field id), coloured as a constant. */
  constant: 'constant',
  local: 'local',
  /** The APK's files (S2-10): the node that holds them, a folder, a file. */
  resources: 'resources',
  folder: 'folder',
  file: 'file',
} as const;

export type TreeNodeKind = (typeof NodeKind)[
  | 'package'
  | 'class'
  | 'interface'
  | 'enum'
  | 'annotation'
  | 'record'
  // The members of a class (S2-20).
  | 'method'
  | 'field'
  | 'constant'
  // The APK's files (S2-10).
  | 'resources'
  | 'folder'
  | 'file'
];
/** What symbols/search finds: a class of any flavour, a method or a field. */
export type SymbolKind = (typeof NodeKind)[
  'class' | 'interface' | 'enum' | 'annotation' | 'record' | 'method' | 'field' | 'constant'
];
export type AnnotationKind = (typeof NodeKind)[
  'package' | 'class' | 'method' | 'field' | 'constant' | 'local'
];

/** Phases of project/open, sent as the progress message (forja.protocol.OpenPhase). */
export const OpenPhase = {
  reading: 'reading',
  loading: 'loading',
  indexing: 'indexing',
} as const;

export type OpenPhaseCode = (typeof OpenPhase)[keyof typeof OpenPhase];

/**
 * Prefixes of node ids (forja.protocol.NodeIds). Classes are `Lcom/a/B;`, methods
 * `Lcom/a/B;->m(I)V`, fields `Lcom/a/B;->f:I`; all of them use the original names.
 */
export const NodeIdPrefixes = {
  packagePrefix: 'pkg:',
  localPrefix: 'local:',
  /** The APK's files (S2-10): `res:` holds them, `res:res/` is a folder, `res:res/a.xml` a file. */
  resourcePrefix: 'res:',
} as const;

export interface OpenProjectParams {
  /** Absolute path of the APK, DEX, JAR or AAR. */
  readonly path: string;
  readonly progressToken?: string;
  /** Without them, those of `JadxOptions.DEFAULTS` in the engine. */
  readonly options?: JadxOptions;
  /** Absolute path of the folder where the code searched is kept (S3-08); without it, nowhere. */
  readonly cacheDir?: string;
}

/** What jadx says of its own work in the code, each with those before it. */
export const COMMENTS_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type CommentsLevel = (typeof COMMENTS_LEVELS)[number];

/** How jadx decompiles a project (S3-07): chosen in Settings, used when it opens. */
export interface JadxOptions {
  /** Names of their own for short or repeated ones; never for packages. */
  readonly deobfuscation: boolean;
  readonly commentsLevel: CommentsLevel;
  /** jadx's best attempt at the methods it could not fully decompile. */
  readonly showInconsistentCode: boolean;
}

export interface ProjectSummary {
  readonly name: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly classCount: number;
  readonly loadMillis: number;
  readonly jadxVersion: string;
  /** Set for a React Native app (S3-14). */
  readonly reactNative?: ReactNative | null;
  /** Set if some DEX files could not be read: their code is not in the project (#240). */
  readonly leftOut?: LeftOutCode | null;
}

export interface LeftOutCode {
  readonly count: number;
  /** The first of them, as the APK names them. */
  readonly names: readonly string[];
}

/** What the JavaScript of a React Native APK is. Without a bundle, its fields are absent. */
export interface ReactNative {
  /** The node of the bundle. */
  readonly bundle?: string | null;
  readonly kind?: 'hermes' | 'javascript' | 'unknown' | null;
  /** Of the Hermes bytecode. */
  readonly version?: number | null;
}

/** A function of a Hermes file: name, params, size and offset; -1 in a number not read. */
export type HermesFunction = readonly [name: string, params: number, size: number, offset: number];
export type HermesTable = 'strings' | 'functions';
export type HermesString = readonly [text: string, identifier: boolean];

/** A slice of a Hermes bytecode file (hermes/content, S3-14). */
export interface HermesContentResult {
  readonly version: number;
  readonly functionCount: number;
  readonly stringCount: number;
  readonly functionRows: number;
  readonly stringRows: number;
  readonly functions: readonly HermesFunction[];
  readonly strings: readonly HermesString[];
  readonly cut: boolean;
}

export interface TreeNode {
  readonly id: string;
  readonly kind: TreeNodeKind;
  /** Empty for the default package, which the app names with its own strings. */
  readonly name: string;
  readonly hasChildren: boolean;
  /**
   * For a package, the top-level classes in it and in its subpackages; for a folder of resources,
   * its files. Absent for a class.
   */
  readonly classes?: number | null;
  /** For a method, the types of its parameters, `(Bundle, int)` (S2-20). */
  readonly params?: string;
  /**
   * For a method, its return type (none for a constructor); for a field, its type; for a file of
   * resources, its ResourceType.
   */
  readonly type?: string;
  /** A member the compiler made (synthetic or bridge), which jadx usually leaves out of the code. */
  readonly synthetic?: boolean;
}

export interface OpenProjectResult {
  readonly project: ProjectSummary;
  readonly roots: readonly TreeNode[];
}

export interface TreeChildrenParams {
  /** `null` asks for the roots. */
  readonly nodeId: string | null;
}

export interface TreeChildrenResult {
  readonly children: readonly TreeNode[];
}

/** A range of a name or a line as UTF-16 offsets: `start` included, `end` excluded. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export interface TreeFilterParams {
  /**
   * Text to look for in class names, case-insensitive. With a dot it is matched against the
   * qualified name; `$` counts as a dot. Also in the names of the APK's files (S2-10), or their
   * paths when it has a slash.
   */
  readonly query: string;
  /** Most matching classes and files to return; `null` for the engine's default (2000). */
  readonly limit: number | null;
}

/** A node of a filtered tree: the tree's own node and the part of its children kept. */
export interface FilterNode {
  readonly node: TreeNode;
  /** Where the name matches; absent on a node that only leads to a match. */
  readonly match?: TextRange | null;
  readonly children: readonly FilterNode[];
}

export interface TreeFilterResult {
  readonly roots: readonly FilterNode[];
  /** Matching classes and files in all, including those beyond the limit. */
  readonly matches: number;
  readonly truncated: boolean;
}

export interface ClassCodeParams {
  readonly classId: string;
}

/**
 * A symbol in the code, as it travels: `[start, end, kind, nodeId, declaration]`, and for a
 * parameter or local variable that can be renamed its `renameId` after them. Offsets are
 * UTF-16 indexes into `code`. The range may cover a keyword: `super`/`this` for constructor
 * calls and `new` for the declaration of an anonymous class.
 */
export type CodeAnnotation = readonly [
  start: number,
  end: number,
  kind: AnnotationKind,
  nodeId: string,
  declaration: boolean,
  renameId?: string,
];

export interface ClassCodeResult {
  /** The top-level class rendered; an inner class is found among the annotations. */
  readonly classId: string;
  readonly code: string;
  /** Sorted by start. */
  readonly annotations: readonly CodeAnnotation[];
}

/** What a file of resources is (forja.protocol.ResourceType), for its icon and how it shows. */
export const ResourceType = {
  manifest: 'manifest',
  xml: 'xml',
  table: 'table',
  image: 'image',
  text: 'text',
  json: 'json',
  dex: 'dex',
  native: 'native',
  font: 'font',
  archive: 'archive',
  media: 'media',
  other: 'other',
} as const;
export type ResourceType = (typeof ResourceType)[keyof typeof ResourceType];

/** Text larger than this is described, not shown (ResourceTree.TEXT_LIMIT, RNF-18). */
export const RESOURCE_TEXT_LIMIT = 8_000_000;
/** Images larger than this are described, not shown (ResourceTree.IMAGE_LIMIT). */
export const RESOURCE_IMAGE_LIMIT = 16_000_000;

/** What resource/content gives for a file of the APK (S2-10). */
export interface ResourceContentResult {
  readonly nodeId: string;
  readonly type: ResourceType;
  /** Its bytes; -1 if unknown. For a res/values file made from the table, its characters. */
  readonly size: number;
  /** Text in the editor, an image, Hermes's tables, or a card that says what it is. */
  readonly show: 'text' | 'image' | 'file' | 'hermes';
  /** Over the limit for its kind: described, not read. */
  readonly tooLarge: boolean;
  readonly language?: 'xml' | 'json' | 'plain' | null;
  readonly code?: string | null;
  /** Sorted by start; in the Manifest, the classes its components name. */
  readonly annotations: readonly CodeAnnotation[];
  readonly mime?: string | null;
  /** The image's bytes, in base64. */
  readonly data?: string | null;
  /** Where it is in the APK, when jadx restored a shortened name (`res/-1.xml`). */
  readonly apkPath?: string | null;
}

export type StringKind = 'string' | 'plural' | 'array';

/** A language of the APK: its qualifier (`''` for the default) and its rows (S2-11). */
export interface StringLocale {
  readonly id: string;
  readonly count: number;
}

/** A string of a language, a quantity of a plural (`days[one]`) or an item of an array. */
export interface StringRow {
  readonly name: string;
  /** As the XML holds it, its entities read: Android's own escapes stay. */
  readonly value: string;
  readonly kind: StringKind;
  /** Its line (from 1) in what resource/content serves for `file`. */
  readonly line: number;
  readonly file: string;
  /** Its field in an `R` class of the APK; absent without one. */
  readonly field?: string | null;
  /** The value was cut at 10,000 characters. */
  readonly cut?: boolean | null;
}

/** `resource/strings` (S2-11): a slice of the strings of one language. */
export interface ResourceStringsResult {
  readonly locales: readonly StringLocale[];
  readonly strings: readonly StringRow[];
  readonly total: number;
  /** Rows of this language that the limits left out. */
  readonly left: number;
  /** Files of it that could not be read whole. */
  readonly unread: number;
}

/** A yes or no of the application in the Manifest: `value` is `true`, `false` or a reference. */
export interface SummarySetting {
  readonly value: string;
  /** Written in the Manifest, or Android's default for the target. */
  readonly declared: boolean;
}

export interface SummaryPermission {
  readonly name: string;
  /** The first Android version it is asked for in. */
  readonly minSdk?: string | null;
  /** The last Android version it is asked for in. */
  readonly maxSdk?: string | null;
}

/** A component other apps can reach, or that may be. */
export interface SummaryComponent {
  readonly kind: 'activity' | 'activity-alias' | 'service' | 'receiver' | 'provider';
  /** With the class's original name: empty if it has none. */
  readonly name: string;
  /** The class it runs (an alias, its target's); absent if it is not in the APK. */
  readonly classId?: string | null;
  /** Of an alias, the activity it opens: empty if it names none. */
  readonly target?: string | null;
  readonly why: 'declared' | 'filter' | 'oldProvider' | 'unknown';
  /** The attribute as written. */
  readonly exported?: string | null;
  readonly permission?: string | null;
  /** Of a provider, when reading and writing do not ask for the same. */
  readonly readPermission?: string | null;
  readonly writePermission?: string | null;
  /** The attribute as written, unless it is `true`. */
  readonly enabled?: string | null;
}

export interface SummaryProcess {
  /** As the system names it: `com.a:sync`, or one of its own. */
  readonly name: string;
  /** The original names of the components that run in it. */
  readonly classes: readonly string[];
}

/** `apk/summary` (S2-14): what the Manifest says of the APK. */
export interface ApkSummaryResult {
  /** Only `ok` and `partial` (broken XML: what comes before) have more. */
  readonly status: 'ok' | 'partial' | 'none' | 'tooLarge' | 'unreadable';
  readonly packageName?: string | null;
  readonly versionName?: string | null;
  readonly versionCode?: string | null;
  readonly minSdk?: string | null;
  readonly targetSdk?: string | null;
  /**
   * The API level the defaults are for; NEWEST_TARGET if it is the name of a version, and 0 if the
   * Manifest is damaged before it comes: then the settings may be missing too.
   */
  readonly target: number;
  readonly debuggable?: SummarySetting | null;
  readonly allowBackup?: SummarySetting | null;
  readonly cleartext?: SummarySetting | null;
  readonly networkSecurityConfig?: string | null;
  /** An attribute is out of Android's namespace: it counts, but no usual tool writes it so. */
  readonly odd: boolean;
  readonly permissions: readonly SummaryPermission[];
  readonly components: readonly SummaryComponent[];
  /** Where the application runs: its package, or what it says. */
  readonly mainProcess?: string | null;
  /** The processes that are not the main one, with what runs in them, exported or not. */
  readonly processes: readonly SummaryProcess[];
  /** How many more the limit left out. */
  readonly permissionsLeft: number;
  readonly componentsLeft: number;
}

/** ApkSummary.NEWEST in the engine. */
export const NEWEST_TARGET = 10_000;

/** Result of node/usages: the top-level classes whose code may use the symbol (S2-04). */
export interface UsagesResult {
  readonly classes: readonly TreeNode[];
  /**
   * jadx may also have written the symbol where its lists do not say: a constant (javac copies its
   * value, jadx writes the name back: `R.id.share`) or a class holding one. Only searching every
   * class finds those.
   */
  readonly partial: boolean;
  /**
   * Of `classes`, the ids of those whose bytecode uses the symbol: if the Java of one does not
   * name it, the panel says so (#100).
   */
  readonly used: readonly string[];
}

/** One use of a symbol in a class's code. */
export interface UsagePlace {
  /** Offsets of the name in the code of class/code for the same class. */
  readonly start: number;
  readonly end: number;
  /** From 1; with `table`, the row's index in it, from 0. */
  readonly line: number;
  /** The line without its indentation (cut around the name if very long). */
  readonly text: string;
  /** Where the name is in `text`. */
  readonly from: number;
  readonly to: number;
  /** In a line of Java, the names with non-ASCII characters in `text` (S2-21). */
  readonly oddNames?: readonly TextRange[];
  /** In a Hermes file (S3-14), the table the match is in: `start` and `end` are in its text. */
  readonly table?: HermesTable;
}

/** Result of node/usagesIn: where the symbol is used in one top-level class. */
export interface UsagesInResult {
  readonly classId: string;
  readonly places: readonly UsagePlace[];
}

/** A class, method or field that matches a `symbols/search` (S2-05). */
export interface SymbolHit {
  /** Its node id, as the code's annotations name it. */
  readonly id: string;
  readonly kind: SymbolKind;
  /** Its name in the code (jadx's, if it renamed it). */
  readonly name: string;
  /** Its name in the APK, when jadx renamed it (absent, as the engine leaves nulls out, otherwise). */
  readonly original?: string | null;
  /** A method's parameter types, `(int, String)`; a field's type; absent for a class. */
  readonly detail?: string | null;
  /** A member's class, a class's package ('' for the default package). */
  readonly owner: string;
  /** The class to open: itself, or the class that declares the member. */
  readonly classId: string;
  /** Positions of the query's letters in `name`, or in `original` with `byOriginal`. */
  readonly marks: readonly number[];
  readonly byOriginal: boolean;
}

/** The classes that match first, then the members, each best first. */
export interface SymbolSearchResult {
  readonly hits: readonly SymbolHit[];
  /** More names matched than were returned. */
  readonly more: boolean;
}

/** What global search looks for (S2-07): the same matcher for names and for text. */
export interface SearchQuery {
  /** Not stripped: spaces count. One line, at most MAX_SEARCH_QUERY characters. */
  readonly query: string;
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  readonly regex: boolean;
}

/** `search/names`: answered with a SymbolSearchResult, classes first. */
export interface SearchNamesParams extends SearchQuery {
  /** 1 to 2000; 500 if absent. */
  readonly limit?: number;
}

export type TextScope = 'code' | 'resources';

/** `search/text`: the items [from, to) of the scope's fixed order. */
export interface SearchTextParams extends SearchQuery {
  readonly scope: TextScope;
  readonly from: number;
  readonly to: number;
}

/** The matches in one class or one file of resources. */
export interface SearchGroup {
  /** Its place in the scope's order. */
  readonly index: number;
  readonly node: TreeNode;
  /**
   * At most 100, offsets in the text of class/code or resource/content; in a Hermes file, rows of
   * its tables.
   */
  readonly places: readonly UsagePlace[];
  /** All its matches, counted up to 10,000. */
  readonly count: number;
}

export interface SearchTextResult {
  readonly groups: readonly SearchGroup[];
  /** Where to go on from: the engine stops early after a while. */
  readonly next: number;
  /** The items in the scope. */
  readonly total: number;
  /** Items of this answer that could not be searched. */
  readonly failed: number;
  /** Hermes files of this answer searched only in part: too large to read whole, or too slow. */
  readonly partial: number;
}

/** The Unicode name of a character (`text/characters`, S2-21); `UNASSIGNED` for none. */
export interface CharacterName {
  readonly codePoint: number;
  readonly name: string;
}

/** One name per code point asked, in the same order. */
export interface CharactersResult {
  readonly characters: readonly CharacterName[];
}

/** `trace/start` (S3-16): the value to follow, as the code shows it. */
export interface TraceStartParams {
  /** The class whose Java it is in. */
  readonly classId: string;
  /**
   * What the annotation there names: a local, a method called or a field. Absent for a call the
   * code does not annotate: a function outside the APK.
   */
  readonly nodeId?: string;
  /** Where that annotation, or the call's name, starts in the code of class/code. */
  readonly start: number;
  /** The most functions the graph may hold; the engine's choice if absent. */
  readonly limit?: number;
}

/** `trace/more` and `trace/close`: a trace that `trace/start` gave. */
export interface TraceParams {
  readonly trace: number;
}

/** `trace/expand` (S3-18): follow what a trace left out for lack of room. */
export interface TraceExpandParams {
  readonly trace: number;
  /** The node to go on from; all those with something left out if absent. */
  readonly nodeId?: string;
  /** How many functions more the graph may have; the engine's choice if absent. */
  readonly more?: number;
}

/** The most functions a graph can have (ProjectService.MAX_TRACE_LIMIT). */
export const TRACE_MAX = 1500;

/** A place in the bytecode, to ask `trace/place` for. */
export interface TracePoint {
  readonly methodId: string;
  /** The address of an instruction, `-1 - n` for the parameter `n`, or `DECLARATION`. */
  readonly offset: number;
}

/** The `offset` of where the method is declared (TracePoint.DECLARATION). */
export const DECLARATION = -0x80000000;

export type TraceNodeKind = 'method' | 'constructor' | 'initializer' | 'field';

export type TraceCutKind =
  | 'limit'
  | 'manyTargets'
  | 'manyUsers'
  | 'native'
  | 'unreadable'
  | 'noImplementation'
  | 'noCallers'
  | 'outsideCaller'
  | 'reflection'
  | 'dynamic'
  | 'thrown'
  | 'outsideField'
  | 'neverWritten';

/** Why the value is not followed further from a node. */
export interface TraceCut {
  readonly why: TraceCutKind;
  /** How many were left out, where it can be counted; else 1. */
  readonly count: number;
}

/** A function the value goes through, or the field the trace started in. */
export interface TraceNode {
  readonly id: string;
  readonly kind: TraceNodeKind;
  /** As the code writes it; a constructor's is its class's. */
  readonly name: string;
  /** Its class, with the ones around it: `Outer.Inner`. */
  readonly owner: string;
  readonly packageName: string;
  /** The types of a function's parameters, `(Bundle, int)`. */
  readonly params?: string;
  /** Not looked into: Android, Java or a library known by its name. */
  readonly library: boolean;
  /** Where the trace started. */
  readonly origin: boolean;
  /** Where the value comes into it; absent for one not looked into. */
  readonly enter?: TracePoint | null;
  readonly cuts: readonly TraceCut[];
}

/** A way the value goes from one node to another. */
export interface TraceEdge {
  /** Its index in the nodes of the answer. */
  readonly from: number;
  readonly to: number;
  readonly way: 'argument' | 'return' | 'field';
  /** Which argument, from 1; 0 is the object the function is called on, -1 no argument. */
  readonly arg: number;
  /** For `field`, its name. */
  readonly field?: string | null;
  /** The bytecode says so; if not, it may go this way. */
  readonly certain: boolean;
  /** Found following where the value goes. */
  readonly ahead: boolean;
  /** Found following where it comes from. */
  readonly behind: boolean;
  /** Where it happens, some of them if there are many. */
  readonly places: readonly TracePoint[];
}

/** Answer of `trace/start`, `trace/more` and `trace/expand`: the whole graph so far. */
export interface TraceResult {
  /** The number to go on with. */
  readonly trace: number;
  readonly nodes: readonly TraceNode[];
  readonly edges: readonly TraceEdge[];
  readonly done: boolean;
  /** The most functions it may have. */
  readonly limit: number;
}

/** Answer of `trace/place`. */
export interface TracePlaceResult {
  /** The top-level class whose code shows it. */
  readonly classId: string;
  /** `smali` if the Java leaves that function out. */
  readonly view: 'java' | 'smali';
  readonly place: UsagePlace;
}

/** `method/cfg` (S2-16): the flow graph of a method. */
export interface MethodCfgParams {
  readonly methodId: string;
  /** Which code the lines of the blocks are asked in. */
  readonly view: 'java' | 'smali';
}

export interface FlowLine {
  /** Which code it is of: a block with no Java of its own shows its smali. */
  readonly view: 'java' | 'smali';
  /** The position of `text` in the class's code of that view (`class/code` or `class/smali`). */
  readonly start: number;
  /** Without indentation nor line end. */
  readonly text: string;
}

export interface FlowBlock {
  /** The address of its first instruction, in code units. */
  readonly offset: number;
  readonly lines: readonly FlowLine[];
  /** Lines left out of a very long block. */
  readonly more: number;
  /** It ends in a return or a throw. */
  readonly exit: boolean;
}

export type FlowEdgeKind = 'taken' | 'notTaken' | 'next' | 'case' | 'default' | 'exception';

export interface FlowEdge {
  /** Its index in `blocks`. */
  readonly from: number;
  readonly to: number;
  readonly kind: FlowEdgeKind;
  /** A case's keys, or the classes an exception edge catches (`any` for a catch-all). */
  readonly labels: readonly string[];
  /** It closes a loop: without these edges the graph has no cycles. */
  readonly back: boolean;
  /**
   * For `taken` and `notTaken`, whether the condition the block shows is true on this way: the
   * bytecode often jumps when the Java condition is false. Null when the code shown does not say
   * it, and for the other kinds.
   */
  readonly holds?: boolean | null;
}

/** Answer of `method/cfg`. */
export interface MethodCfgResult {
  readonly methodId: string;
  readonly view: 'java' | 'smali';
  /** The top-level class whose code the positions of the lines are in. */
  readonly classId: string;
  /** The entry first, then those it reaches by address, then the dead ones by address. */
  readonly blocks: readonly FlowBlock[];
  /** By `from`, then by kind in the order of `FlowEdgeKind`, then by `to`. */
  readonly edges: readonly FlowEdge[];
  /** Blocks left out by the size limit; 0 when the graph is whole. */
  readonly left: number;
}

/** `class/calls` (S2-18): the calls of and to the functions of a class. */
export interface ClassCallsParams {
  readonly classId: string;
}

export type CallNodeNote =
  | 'native'
  | 'abstract'
  | 'reflection'
  | 'dynamic'
  | 'unreadable'
  | 'outsideCaller'
  /** A call may run it that no edge says: it is one of too many functions that answer it. */
  | 'shared'
  /** It has calls whose other end the size limit left out. */
  | 'cut'
  /** In a React Native app (S3-14): JavaScript may call it, and it calls JavaScript. */
  | 'fromJavaScript'
  | 'toJavaScript';

export interface CallNode {
  readonly id: string;
  readonly kind: Exclude<TraceNodeKind, 'field'>;
  /** As the code writes it; a constructor's is its class's. */
  readonly name: string;
  /** Its class, with the ones around it: `Outer.Inner`. */
  readonly owner: string;
  readonly packageName: string;
  readonly params: string;
  /** The class that declares it, the innermost one. */
  readonly classId: string;
  /** Android, Java or a library known by its name. */
  readonly library: boolean;
  /** False for a function that is not in the APK. */
  readonly inApp: boolean;
  /** How many functions a call to it may run, too many to be in the graph; else 0. */
  readonly implementations: number;
  readonly notes: readonly CallNodeNote[];
  /** How many other functions call it, and it calls; -1 when not counted (yet). */
  readonly callers: number;
  readonly callees: number;
}

export interface CallEdge {
  /** Indices in `nodes`. */
  readonly from: number;
  readonly to: number;
  /** `implementation`: `from` is abstract and `to` runs in its place. */
  readonly kind: 'call' | 'implementation';
  readonly certain: boolean;
  /** The other function the call names, `Owner.name`, when it is not `to`. */
  readonly through?: string | null;
  /** Where the calls are, at most 20; none for an implementation. */
  readonly places: readonly TracePoint[];
}

/** Answer of `class/calls`. */
export interface ClassCallsResult {
  readonly classId: string;
  /** The class's own functions first, in the order of its code. */
  readonly nodes: readonly CallNode[];
  /** Only those with an end in the class. */
  readonly edges: readonly CallEdge[];
  /** Functions left out by the size limit. */
  readonly left: number;
  /** There were more callers than could be read. */
  readonly partial: boolean;
}

/** What a note is tied to (S3-05): `note/anchor` answers it for a line. */
export interface NoteAnchor {
  /** The raw id of a class, a method or a field. */
  readonly node: string;
  /** The address of an instruction of the method, in code units; null for the declaration. */
  readonly offset: number | null;
}

export interface NoteAnchorParams {
  /** The class whose code the position is in. */
  readonly classId: string;
  readonly view: 'java' | 'smali';
  /** Any position of the line, in `class/code` or `class/smali`. */
  readonly position: number;
}

export interface NotePlacesParams {
  readonly classId: string;
  readonly view: 'java' | 'smali';
  readonly anchors: readonly NoteAnchor[];
}

export interface NotePlace {
  /** The first character of the line that is not a space. */
  readonly start: number;
  /** False when the view does not write what the anchor names: this is the nearest it has. */
  readonly exact: boolean;
}

/** Answer of `note/places`: one for each anchor, null for one not of the class. */
export interface NotePlacesResult {
  readonly places: readonly (NotePlace | null)[];
}

export interface NodeDescribeParams {
  readonly ids: readonly string[];
}

export interface NodeDescription {
  readonly id: string;
  /** A `NodeKind`, `method`, `constructor` or `initializer`. */
  readonly kind: string;
  readonly name: string;
  /** The class that declares it, without its package: `Outer.Inner`. */
  readonly owner: string;
  /** The top-level class whose code writes it, its name without the package, and the package. */
  readonly classId: string;
  readonly top: string;
  readonly pkg: string;
  /** A method's or constructor's parameters: `(int, String)`. */
  readonly params: string | null;
  /** To sort those of one top-level class as its code declares them. */
  readonly order: number;
  /** Its declaration on one line, types without their package (S2-13). */
  readonly signature: string;
}

/** Answer of `node/describe`: one for each id, null for one the APK does not have. */
export interface NodeDescribeResult {
  readonly nodes: readonly (NodeDescription | null)[];
}

/** `node/rename` (S3-01). */
export interface NodeRenameParams {
  /** A class, method or field, or the `renameId` of a parameter or local variable. */
  readonly nodeId: string;
  /** Null goes back to the name it had before the user renamed it. */
  readonly name: string | null;
}

/** Why a rename was not done (forja.protocol.RenameRefusal). */
export type RenameRefusalReason =
  | 'notAnIdentifier'
  | 'reservedWord'
  | 'taken'
  | 'outsideTheApk'
  | 'constructor'
  | 'unknown'
  | 'notRenamable';

/** The longest name a rename takes, in UTF-16 chars. */
export const MAX_RENAME_NAME = 200;

export interface NodeRenameResult {
  /** The name the symbol has now; empty if it is not known. */
  readonly name: string;
  readonly refused?: {
    readonly reason: RenameRefusalReason;
    /** Who has the name (`taken`: a node id or renameId) or the class outside the APK. */
    readonly detail?: string;
  };
  /** The top-level classes whose code has to be read again. */
  readonly changed: readonly string[];
  /** The other methods renamed with it. */
  readonly family: readonly string[];
}

/** `renames/set`: all the names the user gave, replacing those there were. */
export interface RenamesSetParams {
  readonly renames: readonly { readonly node: string; readonly name: string }[];
}

/** The most renames `renames/set` takes. */
export const MAX_RENAMES = 10_000;

export interface RenamesSetResult {
  readonly refused: readonly { readonly node: string; readonly reason: RenameRefusalReason }[];
}

/** `renames/check` (S3-13): one for each entry of its RenamesSetParams. Nothing is renamed. */
export interface RenamesCheckResult {
  readonly checked: readonly RenameCheck[];
}

export interface RenameCheck {
  /** The id Forja has for the symbol: as asked, but a parameter given as a variable. */
  readonly node: string;
  /** The other methods that would be renamed with it. */
  readonly family: readonly string[];
  /** Why the name cannot be given. */
  readonly reason?: RenameRefusalReason;
}

/** `method/signature` (S3-06): a method as a Frida script names it. Raw names, as at run time. */
export interface MethodSignatureResult {
  readonly methodId: string;
  /** As `Java.use` takes it: `com.a.B$C`. */
  readonly className: string;
  /** As the dex file has it: a constructor is `<init>`. */
  readonly name: string;
  /** As `.overload` takes them: `int`, `java.lang.String`, `[B`. */
  readonly params: readonly string[];
  readonly returns: string;
  readonly isStatic: boolean;
  readonly isAbstract: boolean;
  readonly isNative: boolean;
  readonly isConstructor: boolean;
  readonly isStaticInit: boolean;
  /** Its class file says generic types (`T`), which Frida may read instead of the erased ones. */
  readonly isGeneric: boolean;
  /** A constructor whose generic signature, which Frida reads, leaves out some of its parameters. */
  readonly hiddenParams: boolean;
  /** How many methods of that name the class declares. */
  readonly overloads: number;
  /** Another has the same parameters: `.overload` cannot tell them apart. */
  readonly sameParams: boolean;
}

/** Which side of a function `method/calls` opens. */
export type CallsWayName = 'callers' | 'callees';

/** `method/calls` (S2-19): the calls around the functions of a graph. */
export interface MethodCallsParams {
  readonly shown: readonly string[];
  /** The one of `shown` to open; null for only the calls and counts of `shown`. */
  readonly open: string | null;
  readonly way: CallsWayName | null;
  readonly more: number;
}

/** Answer of `method/calls`. */
export interface MethodCallsResult {
  /** Those of `shown`, in its order, then the new ones. */
  readonly nodes: readonly CallNode[];
  /** Every call among all of them. */
  readonly edges: readonly CallEdge[];
  /** How many more there are of what was opened. */
  readonly left: number;
  /** There were more callers of it than could be read. */
  readonly partial: boolean;
}
