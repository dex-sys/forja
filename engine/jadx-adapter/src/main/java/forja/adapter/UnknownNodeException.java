package forja.adapter;

/** A node id that does not exist in the open project. */
public final class UnknownNodeException extends RuntimeException {
    private static final long serialVersionUID = 1L;

    public UnknownNodeException(String nodeId) {
        super("Unknown node: " + nodeId);
    }
}
