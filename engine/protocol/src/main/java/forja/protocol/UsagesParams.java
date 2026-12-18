package forja.protocol;

/**
 * Params of {@code node/usages}: which classes use a class, a method or a field.
 *
 * @param nodeId the symbol, as the code's annotations name it
 * @param everywhere every top-level class of the project, not only those jadx lists: for a result
 *     that was {@link UsagesResult#partial() partial}. {@code null} is false
 */
public record UsagesParams(String nodeId, Boolean everywhere) {

    /** Only the classes jadx lists. */
    public UsagesParams(String nodeId) {
        this(nodeId, null);
    }
}
