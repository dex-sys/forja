// Protocol between the app and the engine. Mirrors engine/protocol (forja.protocol);
// protocol-mirror.test.ts checks that both sides agree.

export interface ProtocolVersion {
  readonly major: number;
  readonly minor: number;
}

/** The version this app speaks. Must match ProtocolVersion.CURRENT in the engine. */
export const PROTOCOL_VERSION: ProtocolVersion = { major: 0, minor: 7 };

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
  nodeUsages: 'node/usages',
  nodeUsagesIn: 'node/usagesIn',
  symbolsSearch: 'symbols/search',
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
} as const;

export interface OpenProjectParams {
  /** Absolute path of the APK, DEX, JAR or AAR. */
  readonly path: string;
  readonly progressToken?: string;
}

export interface ProjectSummary {
  readonly name: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly classCount: number;
  readonly loadMillis: number;
  readonly jadxVersion: string;
}

export interface TreeNode {
  readonly id: string;
  readonly kind: TreeNodeKind;
  /** Empty for the default package, which the app names with its own strings. */
  readonly name: string;
  readonly hasChildren: boolean;
  /** For a package, the top-level classes in it and in its subpackages. Absent for a class. */
  readonly classes?: number | null;
  /** For a method, the types of its parameters, `(Bundle, int)` (S2-20). */
  readonly params?: string;
  /** For a method, its return type (none for a constructor); for a field, its type. */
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
   * qualified name; `$` counts as a dot.
   */
  readonly query: string;
  /** Most matching classes to return; `null` for the engine's default (2000). */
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
  /** Matching classes in all, including those beyond the limit. */
  readonly matches: number;
  readonly truncated: boolean;
}

export interface ClassCodeParams {
  readonly classId: string;
}

/**
 * A symbol in the code, as it travels: `[start, end, kind, nodeId, declaration]`. Offsets are
 * UTF-16 indexes into `code`. The range may cover a keyword: `super`/`this` for constructor
 * calls and `new` for the declaration of an anonymous class.
 */
export type CodeAnnotation = readonly [
  start: number,
  end: number,
  kind: AnnotationKind,
  nodeId: string,
  declaration: boolean,
];

export interface ClassCodeResult {
  /** The top-level class rendered; an inner class is found among the annotations. */
  readonly classId: string;
  readonly code: string;
  /** Sorted by start. */
  readonly annotations: readonly CodeAnnotation[];
}

/** Result of node/usages: the top-level classes whose code may use the symbol (S2-04). */
export interface UsagesResult {
  readonly classes: readonly TreeNode[];
  /**
   * jadx may also have written the symbol where its lists do not say: a constant (javac copies its
   * value, jadx writes the name back: `R.id.share`) or a class holding one. Only searching every
   * class finds those.
   */
  readonly partial: boolean;
}

/** One use of a symbol in a class's code. */
export interface UsagePlace {
  /** Offsets of the name in the code of class/code for the same class. */
  readonly start: number;
  readonly end: number;
  /** From 1. */
  readonly line: number;
  /** The line without its indentation (cut around the name if very long). */
  readonly text: string;
  /** Where the name is in `text`. */
  readonly from: number;
  readonly to: number;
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
