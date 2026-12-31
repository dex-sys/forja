import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { AboutChannels, type AboutInfo, type LicenceComponent } from '@shared/about';
import { type EngineStatus, IpcChannels } from '@shared/engine-status';
import {
  ProjectChannels,
  type FileState,
  type ProjectState,
  type RenameAnswer,
  type RecentFile,
  type WorkAnswer,
  type HookedMethod,
} from '@shared/project';
import { ScriptChannels, type ScriptAnswer, type ScriptStamp, type ScriptState } from '@shared/scripts';
import type { MarkChange, UiWork } from '@shared/project-file';
import {
  formatProtocolVersion,
  PROTOCOL_VERSION,
  type ClassCodeResult,
  type NodeDescription,
  type NoteAnchor,
  type NotePlace,
  type ResourceContentResult,
  type HermesContentResult,
  type ApkSummaryResult,
  type ResourceStringsResult,
  type SearchQuery,
  type SearchTextResult,
  type TextScope,
  type CharacterName,
  type TracePlaceResult,
  type TracePoint,
  type CallsWayName,
  type SymbolSearchResult,
  type UsagesInResult,
  type TreeFilterResult,
  type TreeNode,
} from '@shared/protocol';
import { CallsChannels, type CallsAnswer } from '@shared/calls';
import { TableChannels } from '@shared/table';
import { PictureChannels, type PictureChosen } from '@shared/picture';
import { CodeChannels, type ClassProgress, type UsagesSearch } from '@shared/code';
import { NoteChannels } from '@shared/notes';
import {
  FridaChannels,
  type AttachHow,
  type ConsoleBatch,
  type FridaApps,
  type FridaLive,
  type FridaPanelState,
  type InstallAction,
  type InstallState,
  type PatchAction,
  type PatchState,
  type SavedOutput,
  type ScriptFunctions,
  type ServerAction,
  type Talk,
  type TalkAnswer,
} from '@shared/frida';
import { FlowChannels, type FlowAnswer, type FlowView } from '@shared/flow';
import { TraceChannels, type TraceAnswer, type TraceExportAnswer } from '@shared/trace';
import { SettingsChannels, type Settings, type SettingsView } from '@shared/settings';
import { TreeChannels } from '@shared/tree';
import { WindowChannels, type WindowState, type ZoomCommand } from '@shared/window';

/** IPC payloads arrive untyped: each caller states what its channel carries. */
function subscribe(channel: string, listener: (value: unknown) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: unknown) => {
    listener(value);
  };
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

// Minimal, explicit API for the renderer; it grows story by story. The page never hands the
// main process a path of its choosing: dropped files go through webUtils here, and recent
// files are checked against the list in the main process.
const api = {
  protocolVersion: formatProtocolVersion(PROTOCOL_VERSION),
  engine: {
    status: (): Promise<EngineStatus> =>
      ipcRenderer.invoke(IpcChannels.engineStatus) as Promise<EngineStatus>,
    restart: (): Promise<void> => ipcRenderer.invoke(IpcChannels.engineRestart) as Promise<void>,
    /** Subscribes to status changes; returns the unsubscribe function. */
    onStatus: (listener: (status: EngineStatus) => void): (() => void) =>
      subscribe(IpcChannels.engineStatusChanged, (s) => {
        listener(s as EngineStatus);
      }),
  },
  project: {
    state: (): Promise<ProjectState> =>
      ipcRenderer.invoke(ProjectChannels.state) as Promise<ProjectState>,
    onState: (listener: (state: ProjectState) => void): (() => void) =>
      subscribe(ProjectChannels.stateChanged, (s) => {
        listener(s as ProjectState);
      }),
    /** Shows the native open dialog and opens the chosen file. */
    openDialog: (): Promise<void> => ipcRenderer.invoke(ProjectChannels.openDialog) as Promise<void>,
    /** Opens a file dropped on the window (or picked in a file input). */
    openFile: async (file: File): Promise<void> => {
      const path = webUtils.getPathForFile(file);
      if (path) await ipcRenderer.invoke(ProjectChannels.open, path);
    },
    openRecent: (path: string): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.openRecent, path) as Promise<void>,
    cancelOpen: (): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.cancelOpen) as Promise<void>,
    /** Restarts the engine and opens the project on screen in it again (S3-11). */
    recover: (): Promise<void> => ipcRenderer.invoke(ProjectChannels.recover) as Promise<void>,
    /** Opens the project on screen again, with the settings of now (S3-07). */
    reopen: (): Promise<void> => ipcRenderer.invoke(ProjectChannels.reopen) as Promise<void>,
    /** The work kept for the open project (S3-02); `null` if there is none. */
    work: (): Promise<WorkAnswer | null> =>
      ipcRenderer.invoke(ProjectChannels.work) as Promise<WorkAnswer | null>,
    workChanged: (session: number, ui: UiWork): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.workChanged, session, ui) as Promise<void>,
    marksChanged: (session: number, change: MarkChange): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.marksChanged, session, change) as Promise<void>,
    /** Renames a symbol, or with a null name takes its name back (S3-01); `null`: another project. */
    rename: (session: number, node: string, name: string | null): Promise<RenameAnswer | null> =>
      ipcRenderer.invoke(ProjectChannels.rename, session, node, name) as Promise<RenameAnswer | null>,
    /** Cancels the rename under way, if it has not begun: it answers `null` (#195). */
    cancelRename: (session: number): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.cancelRename, session) as Promise<void>,
    /** The main process asks for the work as it is now; `collected` answers it. */
    onCollect: (listener: () => void): (() => void) =>
      subscribe(ProjectChannels.collect, listener),
    collected: (work: { session: number; ui: UiWork } | null): Promise<void> =>
      (work
        ? ipcRenderer.invoke(ProjectChannels.collected, work.session, work.ui)
        : ipcRenderer.invoke(ProjectChannels.collected, null)) as Promise<void>,
    save: (): Promise<void> => ipcRenderer.invoke(ProjectChannels.save) as Promise<void>,
    saveAs: (): Promise<void> => ipcRenderer.invoke(ProjectChannels.saveAs) as Promise<void>,
    retrySave: (): Promise<void> => ipcRenderer.invoke(ProjectChannels.retrySave) as Promise<void>,
    /** Asks for a jadx-gui project and what to do with it (S3-13). */
    importJadx: (): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.importJadx) as Promise<void>,
    fileState: (): Promise<FileState> =>
      ipcRenderer.invoke(ProjectChannels.fileState) as Promise<FileState>,
    onFileState: (listener: (state: FileState) => void): (() => void) =>
      subscribe(ProjectChannels.fileStateChanged, (s) => {
        listener(s as FileState);
      }),
  },
  tree: {
    /** Children of a node; `null` if another project opened meanwhile. */
    children: (nodeId: string): Promise<readonly TreeNode[] | null> =>
      ipcRenderer.invoke(TreeChannels.children, nodeId) as Promise<readonly TreeNode[] | null>,
    /** The tree pruned to the matching classes; `null` if a newer filter replaced this one. */
    filter: (query: string): Promise<TreeFilterResult | null> =>
      ipcRenderer.invoke(TreeChannels.filter, query) as Promise<TreeFilterResult | null>,
  },
  code: {
    /** Decompiled code of the top-level class holding `classId`; `null` if another project opened. */
    classCode: (classId: string): Promise<ClassCodeResult | null> =>
      ipcRenderer.invoke(CodeChannels.classCode, classId) as Promise<ClassCodeResult | null>,
    /** How far it is, while it is on its way (#263). */
    onClassProgress: (listener: (progress: ClassProgress) => void): (() => void) =>
      subscribe(CodeChannels.classProgress, (p) => {
        listener(p as ClassProgress);
      }),
    /** The smali of the top-level class holding `classId` (S2-09); `null` as for classCode. */
    classSmali: (classId: string): Promise<ClassCodeResult | null> =>
      ipcRenderer.invoke(CodeChannels.classSmali, classId) as Promise<ClassCodeResult | null>,
    /** The same, to find a place in it: it does not replace what is asked for the screen. */
    smaliBeside: (classId: string): Promise<ClassCodeResult | null> =>
      ipcRenderer.invoke(CodeChannels.smaliBeside, classId) as Promise<ClassCodeResult | null>,
    /** A method as a Frida script names it (S3-06); `'unknown'` if it is not one of the APK. */
    signature: (methodId: string): Promise<HookedMethod | 'unknown' | null> =>
      ipcRenderer.invoke(CodeChannels.signature, methodId) as Promise<
        HookedMethod | 'unknown' | null
      >,
    /** A file of the APK's resources (S2-10); `null` as for classCode. */
    resourceContent: (nodeId: string): Promise<ResourceContentResult | null> =>
      ipcRenderer.invoke(
        CodeChannels.resourceContent,
        nodeId,
      ) as Promise<ResourceContentResult | null>,
    /** Starts a search for usages, replacing any other: its number and the classes to search. */
    usages: (nodeId: string, everywhere: boolean): Promise<UsagesSearch | null> =>
      ipcRenderer.invoke(CodeChannels.usages, nodeId, everywhere) as Promise<UsagesSearch | null>,
    /** Where the search's symbol is used in one class; `null` once the search is over. */
    usagesIn: (search: number, nodeId: string, classId: string): Promise<UsagesInResult | null> =>
      ipcRenderer.invoke(CodeChannels.usagesIn, search, nodeId, classId) as Promise<UsagesInResult | null>,
    /** Stops the search in progress. */
    stopUsages: (): Promise<void> => ipcRenderer.invoke(CodeChannels.stopUsages) as Promise<void>,
    /** Go to class or symbol (S2-05); `null` if a newer search replaced this one. */
    symbols: (query: string): Promise<SymbolSearchResult | null> =>
      ipcRenderer.invoke(CodeChannels.symbols, query) as Promise<SymbolSearchResult | null>,
    /** Global search (S2-07): starts one, replacing any other, and gives its number. */
    searchStart: (query: SearchQuery): Promise<number> =>
      ipcRenderer.invoke(CodeChannels.searchStart, query) as Promise<number>,
    /** The names that match; `null` once the search is over. */
    searchNames: (search: number): Promise<SymbolSearchResult | null> =>
      ipcRenderer.invoke(CodeChannels.searchNames, search) as Promise<SymbolSearchResult | null>,
    /** The matches in the items [from, to) of a scope; `null` once the search is over. */
    searchText: (
      search: number,
      scope: TextScope,
      from: number,
      to: number,
    ): Promise<SearchTextResult | null> =>
      ipcRenderer.invoke(
        CodeChannels.searchText,
        search,
        scope,
        from,
        to,
      ) as Promise<SearchTextResult | null>,
    searchStop: (): Promise<void> => ipcRenderer.invoke(CodeChannels.searchStop) as Promise<void>,
  },
  /** Where a value goes and comes from (S3-16). `null` answers: another project opened. */
  trace: {
    start: (
      classId: string,
      nodeId: string | undefined,
      start: number,
    ): Promise<TraceAnswer | null> =>
      ipcRenderer.invoke(TraceChannels.start, classId, nodeId, start) as Promise<TraceAnswer | null>,
    /** The graph so far, after going on with it for a while. */
    more: (trace: number): Promise<TraceAnswer | null> =>
      ipcRenderer.invoke(TraceChannels.more, trace) as Promise<TraceAnswer | null>,
    expand: (trace: number, nodeId: string | undefined, more: number): Promise<TraceAnswer | null> =>
      ipcRenderer.invoke(TraceChannels.expand, trace, nodeId, more) as Promise<TraceAnswer | null>,
    close: (trace: number): Promise<void> =>
      ipcRenderer.invoke(TraceChannels.close, trace) as Promise<void>,
    place: (point: TracePoint): Promise<TracePlaceResult | null> =>
      ipcRenderer.invoke(TraceChannels.place, point) as Promise<TracePlaceResult | null>,
    /** Asks where to save the document of a trace (S3-19), and writes it. */
    export: (html: string, name: string): Promise<TraceExportAnswer> =>
      ipcRenderer.invoke(TraceChannels.export, html, name) as Promise<TraceExportAnswer>,
  },
  /** The flow graph of a method (S2-17). `null`: cancelled, or another project opened. */
  flow: {
    get: (request: number, methodId: string, view: FlowView): Promise<FlowAnswer | null> =>
      ipcRenderer.invoke(FlowChannels.get, request, methodId, view) as Promise<FlowAnswer | null>,
    cancel: (request: number): Promise<void> =>
      ipcRenderer.invoke(FlowChannels.cancel, request) as Promise<void>,
  },
  /** A graph saved as an image (S2-19): the user says where, then it is made and written. */
  picture: {
    /** The file chosen, by its number, and its format; null if none. */
    choose: (name: string): Promise<PictureChosen | null> =>
      ipcRenderer.invoke(PictureChannels.choose, name) as Promise<PictureChosen | null>,
    save: (file: number, image: string | Uint8Array): Promise<void> =>
      ipcRenderer.invoke(PictureChannels.save, file, image) as Promise<void>,
  },
  /** The strings table (S2-11). `null`: cancelled, or another project opened. */
  table: {
    strings: (request: number, locale: string, from: number): Promise<ResourceStringsResult | null> =>
      ipcRenderer.invoke(
        TableChannels.strings,
        request,
        locale,
        from,
      ) as Promise<ResourceStringsResult | null>,
    /** A slice of the tables of a Hermes file (S3-14). */
    hermes: (request: number, nodeId: string, from: number): Promise<HermesContentResult | null> =>
      ipcRenderer.invoke(
        TableChannels.hermes,
        request,
        nodeId,
        from,
      ) as Promise<HermesContentResult | null>,
    /** What the Manifest says of the APK (S2-14). */
    summary: (request: number): Promise<ApkSummaryResult | null> =>
      ipcRenderer.invoke(TableChannels.summary, request) as Promise<ApkSummaryResult | null>,
    cancel: (request: number): Promise<void> =>
      ipcRenderer.invoke(TableChannels.cancel, request) as Promise<void>,
  },
  /** Frida and the devices (S5-03): between `open` and `close` there is a panel to see them in. */
  frida: {
    state: (): Promise<FridaPanelState> =>
      ipcRenderer.invoke(FridaChannels.state) as Promise<FridaPanelState>,
    open: (): Promise<void> => ipcRenderer.invoke(FridaChannels.open) as Promise<void>,
    close: (): Promise<void> => ipcRenderer.invoke(FridaChannels.close) as Promise<void>,
    check: (): Promise<void> => ipcRenderer.invoke(FridaChannels.check) as Promise<void>,
    /** The server that Forja puts in a device with root (S5-07). */
    server: (device: string, action: ServerAction): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.server, device, action) as Promise<void>,
    onState: (listener: (state: FridaPanelState) => void): (() => void) =>
      subscribe(FridaChannels.stateChanged, (state) => {
        listener(state as FridaPanelState);
      }),
    /** The live session (S5-06). `project`: the session of the project, for its scripts. */
    apps: (device: string): Promise<FridaApps> =>
      ipcRenderer.invoke(FridaChannels.apps, device) as Promise<FridaApps>,
    live: (): Promise<FridaLive> => ipcRenderer.invoke(FridaChannels.live) as Promise<FridaLive>,
    attach: (project: number, device: string, app: string, how: AttachHow): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.attach, project, device, app, how) as Promise<void>,
    detach: (): Promise<void> => ipcRenderer.invoke(FridaChannels.detach) as Promise<void>,
    load: (project: number, script: string): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.load, project, script) as Promise<void>,
    unload: (script: string): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.unload, script) as Promise<void>,
    onLive: (listener: (live: FridaLive) => void): (() => void) =>
      subscribe(FridaChannels.liveChanged, (live) => {
        listener(live as FridaLive);
      }),
    /** What the console does not have yet; `onOutput` says when there is something. */
    output: (): Promise<ConsoleBatch> =>
      ipcRenderer.invoke(FridaChannels.output) as Promise<ConsoleBatch>,
    onOutput: (listener: () => void): (() => void) => subscribe(FridaChannels.outputReady, listener),
    clear: (): Promise<void> => ipcRenderer.invoke(FridaChannels.clear) as Promise<void>,
    save: (): Promise<SavedOutput> =>
      ipcRenderer.invoke(FridaChannels.save) as Promise<SavedOutput>,
    showSaved: (): Promise<void> => ipcRenderer.invoke(FridaChannels.showSaved) as Promise<void>,
    /** The terminal (S5-10): what the user writes and confirms. It answers once the app has. */
    talk: (asked: Talk): Promise<TalkAnswer> =>
      ipcRenderer.invoke(FridaChannels.talk, asked) as Promise<TalkAnswer>,
    giveUp: (): Promise<void> => ipcRenderer.invoke(FridaChannels.giveUp) as Promise<void>,
    functions: (): Promise<readonly ScriptFunctions[]> =>
      ipcRenderer.invoke(FridaChannels.functions) as Promise<readonly ScriptFunctions[]>,
    /** To go on with what is written up to the caret: `script`, or null in the terminal's own place. */
    names: (script: string | null, before: string): Promise<readonly string[]> =>
      ipcRenderer.invoke(FridaChannels.names, script, before) as Promise<readonly string[]>,
  },
  /** Frida's gadget, put in a copy of the open APK (S5-08). */
  patch: {
    state: (): Promise<PatchState> => ipcRenderer.invoke(FridaChannels.patchState) as Promise<PatchState>,
    look: (arch: string | null): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.patchLook, arch) as Promise<void>,
    act: (action: PatchAction): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.patchAct, action) as Promise<void>,
    onState: (listener: (state: PatchState) => void): (() => void) =>
      subscribe(FridaChannels.patchChanged, (state) => {
        listener(state as PatchState);
      }),
  },
  install: {
    state: (): Promise<InstallState> => ipcRenderer.invoke(FridaChannels.installState) as Promise<InstallState>,
    act: (action: InstallAction): Promise<void> =>
      ipcRenderer.invoke(FridaChannels.installAct, action) as Promise<void>,
    onState: (listener: (state: InstallState) => void): (() => void) =>
      subscribe(FridaChannels.installChanged, (state) => {
        listener(state as InstallState);
      }),
  },
  /** The Frida scripts of the project (S5-05). `null`: another project opened. */
  scripts: {
    list: (session: number): Promise<readonly ScriptState[] | null> =>
      ipcRenderer.invoke(ScriptChannels.list, session) as Promise<readonly ScriptState[] | null>,
    /** With another name if there is one called `file`. */
    add: (session: number, file: string, text: string): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.add, session, file, text) as Promise<ScriptAnswer | null>,
    /** Only over the file of `stamp`; with null, over none. */
    write: (
      session: number,
      id: string,
      text: string,
      stamp: ScriptStamp | null,
    ): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.write, session, id, text, stamp) as Promise<ScriptAnswer | null>,
    rename: (session: number, id: string, file: string): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.rename, session, id, file) as Promise<ScriptAnswer | null>,
    enable: (session: number, id: string, enabled: boolean): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.enable, session, id, enabled) as Promise<ScriptAnswer | null>,
    /** The user has read `text`. */
    approve: (session: number, id: string, text: string): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.approve, session, id, text) as Promise<ScriptAnswer | null>,
    remove: (session: number, id: string): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.remove, session, id) as Promise<ScriptAnswer | null>,
    restore: (session: number, id: string): Promise<ScriptAnswer | null> =>
      ipcRenderer.invoke(ScriptChannels.restore, session, id) as Promise<ScriptAnswer | null>,
    show: (session: number, id: string): Promise<void> =>
      ipcRenderer.invoke(ScriptChannels.show, session, id) as Promise<void>,
    onChanged: (listener: () => void): (() => void) => subscribe(ScriptChannels.changed, listener),
  },
  /** The calls of a class (S2-18). `null`: cancelled, or another project opened. */
  calls: {
    get: (request: number, classId: string): Promise<CallsAnswer | null> =>
      ipcRenderer.invoke(CallsChannels.get, request, classId) as Promise<CallsAnswer | null>,
    /** The calls around the functions of a graph (S2-19). */
    around: (
      request: number,
      shown: readonly string[],
      open: string | null,
      way: CallsWayName | null,
      more: number,
    ): Promise<CallsAnswer | null> =>
      ipcRenderer.invoke(
        CallsChannels.around,
        request,
        shown,
        open,
        way,
        more,
      ) as Promise<CallsAnswer | null>,
    cancel: (request: number): Promise<void> =>
      ipcRenderer.invoke(CallsChannels.cancel, request) as Promise<void>,
  },
  /** What notes and bookmarks are tied to and where they show (S3-05, S3-04). `null`: cancelled, or another project. */
  notes: {
    anchor: (
      request: number,
      classId: string,
      view: 'java' | 'smali',
      position: number,
    ): Promise<NoteAnchor | null> =>
      ipcRenderer.invoke(
        NoteChannels.anchor,
        request,
        classId,
        view,
        position,
      ) as Promise<NoteAnchor | null>,
    places: (
      request: number,
      classId: string,
      view: 'java' | 'smali',
      anchors: readonly NoteAnchor[],
    ): Promise<readonly (NotePlace | null)[] | null> =>
      ipcRenderer.invoke(NoteChannels.places, request, classId, view, anchors) as Promise<
        readonly (NotePlace | null)[] | null
      >,
    describe: (
      request: number,
      ids: readonly string[],
    ): Promise<readonly (NodeDescription | null)[] | null> =>
      ipcRenderer.invoke(NoteChannels.describe, request, ids) as Promise<
        readonly (NodeDescription | null)[] | null
      >,
    cancel: (request: number): Promise<void> =>
      ipcRenderer.invoke(NoteChannels.cancel, request) as Promise<void>,
  },
  /** The settings of this computer (S3-07). */
  settings: {
    get: (): Promise<SettingsView> =>
      ipcRenderer.invoke(SettingsChannels.get) as Promise<SettingsView>,
    /** Answers once they are in the file, or could not be: `problem` says why. */
    set: (settings: Settings): Promise<SettingsView> =>
      ipcRenderer.invoke(SettingsChannels.set, settings) as Promise<SettingsView>,
    /** Deletes the code searched that is on disk (S3-08). */
    clearSearched: (): Promise<SettingsView> =>
      ipcRenderer.invoke(SettingsChannels.clearSearched) as Promise<SettingsView>,
  },
  /** "About Forja" (S3-10): versions and licences. */
  about: {
    info: (): Promise<AboutInfo> => ipcRenderer.invoke(AboutChannels.info) as Promise<AboutInfo>,
    /** `null` in a build with no licence inventory. */
    licences: (): Promise<readonly LicenceComponent[] | null> =>
      ipcRenderer.invoke(AboutChannels.licences) as Promise<readonly LicenceComponent[] | null>,
    licence: (id: string): Promise<string> =>
      ipcRenderer.invoke(AboutChannels.licence, id) as Promise<string>,
    showInFolder: (id: string): Promise<void> =>
      ipcRenderer.invoke(AboutChannels.showInFolder, id) as Promise<void>,
  },
  window: {
    state: (): Promise<WindowState | null> =>
      ipcRenderer.invoke(WindowChannels.state) as Promise<WindowState | null>,
    zoom: (command: ZoomCommand): Promise<void> =>
      ipcRenderer.invoke(WindowChannels.zoom, command) as Promise<void>,
    toggleFullScreen: (): Promise<void> =>
      ipcRenderer.invoke(WindowChannels.toggleFullScreen) as Promise<void>,
    close: (): Promise<void> => ipcRenderer.invoke(WindowChannels.close) as Promise<void>,
  },
  text: {
    /** The Unicode names of some characters (S2-21). */
    characters: (codePoints: readonly number[]): Promise<readonly CharacterName[]> =>
      ipcRenderer.invoke(CodeChannels.characters, codePoints) as Promise<readonly CharacterName[]>,
  },
  recents: {
    list: (): Promise<RecentFile[]> =>
      ipcRenderer.invoke(ProjectChannels.recents) as Promise<RecentFile[]>,
    remove: (path: string): Promise<void> =>
      ipcRenderer.invoke(ProjectChannels.removeRecent, path) as Promise<void>,
    onChange: (listener: () => void): (() => void) =>
      subscribe(ProjectChannels.recentsChanged, listener),
  },
} as const;

export type ForjaApi = typeof api;

contextBridge.exposeInMainWorld('forja', api);
