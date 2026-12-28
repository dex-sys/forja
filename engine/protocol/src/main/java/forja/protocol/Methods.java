package forja.protocol;

/** JSON-RPC method and notification names of the protocol. */
public final class Methods {
    private Methods() {}

    public static final String INITIALIZE = "initialize";
    public static final String SHUTDOWN = "shutdown";
    public static final String EXIT = "exit";

    /** Engine-to-app notification with the progress of a long-running task. */
    public static final String PROGRESS = "$/progress";

    /** App-to-engine notification that cancels a pending request (handled by lsp4j). */
    public static final String CANCEL_REQUEST = "$/cancelRequest";

    /** Loads an APK (or DEX, JAR, AAR) and replaces the open project, if any. */
    public static final String PROJECT_OPEN = "project/open";

    /** Closes the open project and frees its memory. */
    public static final String PROJECT_CLOSE = "project/close";

    /** One level of the package and class tree. */
    public static final String TREE_CHILDREN = "tree/children";

    /** The tree pruned to the classes whose name matches a query. */
    public static final String TREE_FILTER = "tree/filter";

    /** Decompiled Java of a class, with its semantic annotations. */
    public static final String CLASS_CODE = "class/code";

    /** The smali of a class, with the classes and members it names (S2-09). */
    public static final String CLASS_SMALI = "class/smali";

    /** A file of the APK's resources (S2-10): its text, its image or what it is. */
    public static final String RESOURCE_CONTENT = "resource/content";

    /** The strings of one language of the APK, a slice at a time (S2-11). */
    public static final String RESOURCE_STRINGS = "resource/strings";

    /** What the Manifest says of the APK (S2-14); no params. */
    public static final String APK_SUMMARY = "apk/summary";

    /** The functions and strings of a Hermes bytecode file, a slice at a time (S3-14). */
    public static final String HERMES_CONTENT = "hermes/content";

    /** The classes that use a class, a method or a field (S2-04). */
    public static final String NODE_USAGES = "node/usages";

    /** Where a symbol is used in one of those classes, with its line. */
    public static final String NODE_USAGES_IN = "node/usagesIn";

    /** Classes, methods and fields whose name matches a query, fuzzily (S2-05). */
    public static final String SYMBOLS_SEARCH = "symbols/search";

    /** Classes, methods and fields whose name holds a text or matches an expression (S2-07). */
    public static final String SEARCH_NAMES = "search/names";

    /** A text or expression in the code or the resources, a slice at a time (S2-07). */
    public static final String SEARCH_TEXT = "search/text";

    /** Follows a value through the functions of the project (S3-16): the first slice. */
    public static final String TRACE_START = "trace/start";

    /** Goes on with a trace, a slice at a time. */
    public static final String TRACE_MORE = "trace/more";

    /** Follows what a trace left out for lack of room (S3-18). */
    public static final String TRACE_EXPAND = "trace/expand";

    /** Forgets a trace. */
    public static final String TRACE_CLOSE = "trace/close";

    /** Where the code shows a place of a trace. */
    public static final String TRACE_PLACE = "trace/place";

    /** The flow graph of a method, from its bytecode (S2-16). */
    public static final String METHOD_CFG = "method/cfg";

    /** The calls of and to the functions of a class (S2-18). */
    public static final String CLASS_CALLS = "class/calls";

    /** The calls around the functions of a graph opened by hand (S2-19). */
    public static final String METHOD_CALLS = "method/calls";

    /** A method as a Frida script names it (S3-06). */
    public static final String METHOD_SIGNATURE = "method/signature";

    /** The Unicode names of some characters, to tell the look-alikes apart (S2-21). */
    public static final String TEXT_CHARACTERS = "text/characters";

    /** What a note written on a line of the code is tied to (S3-05). */
    public static final String NOTE_ANCHOR = "note/anchor";

    /** Where the code of a class shows what notes are tied to. */
    public static final String NOTE_PLACES = "note/places";

    /** The names of some classes, methods and fields, by their ids. */
    public static final String NODE_DESCRIBE = "node/describe";

    /** Gives a class, method, field or variable another name, or its old one back (S3-01). */
    public static final String NODE_RENAME = "node/rename";

    /** All the names the user gave, sent once when a project opens. */
    public static final String RENAMES_SET = "renames/set";

    /** Whether some names could be given, and what each would rename. Changes nothing (S3-13). */
    public static final String RENAMES_CHECK = "renames/check";
}
