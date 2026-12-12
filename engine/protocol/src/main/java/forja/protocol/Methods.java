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
}
