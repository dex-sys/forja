package forja.protocol;

/** JSON-RPC error codes used by the engine, on top of the JSON-RPC 2.0 standard ones. */
public final class ErrorCodes {
    private ErrorCodes() {}

    // JSON-RPC 2.0 standard codes.
    public static final int INVALID_REQUEST = -32600;
    public static final int METHOD_NOT_FOUND = -32601;
    public static final int INVALID_PARAMS = -32602;
    public static final int INTERNAL_ERROR = -32603;

    /** Request received before {@code initialize}. Same code as LSP. */
    public static final int SERVER_NOT_INITIALIZED = -32002;

    /** The app and the engine speak incompatible major protocol versions. */
    public static final int PROTOCOL_MISMATCH = -32010;

    /** The request needs an open project and there is none. */
    public static final int PROJECT_NOT_OPEN = -32011;

    /** The node id does not exist in the open project. */
    public static final int NODE_NOT_FOUND = -32012;

    /** The input file cannot be opened: missing, unreadable, or not an APK, DEX, JAR or AAR. */
    public static final int INPUT_UNREADABLE = -32013;

    /** The value to trace is not in the bytecode where the code shows it, or the trace is gone. */
    public static final int TRACE_NOT_FOUND = -32014;

    /** The method has no code (abstract, native), or its bytecode cannot be read. */
    public static final int NO_CODE = -32015;

    /**
     * Another file cannot be opened: a class of the open project is still being decompiled, which
     * cannot be stopped. A new engine can open it.
     */
    public static final int PROJECT_BUSY = -32016;

    /** Request cancelled with {@code $/cancelRequest}. Same code as LSP. */
    public static final int REQUEST_CANCELLED = -32800;
}
