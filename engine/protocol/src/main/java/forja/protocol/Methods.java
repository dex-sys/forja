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
}
