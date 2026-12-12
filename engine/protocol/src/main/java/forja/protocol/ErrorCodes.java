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

    /** Request cancelled with {@code $/cancelRequest}. Same code as LSP. */
    public static final int REQUEST_CANCELLED = -32800;
}
