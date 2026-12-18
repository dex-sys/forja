package forja.protocol;

/**
 * Params of {@code node/usagesIn}: where a symbol is used in one class.
 *
 * @param nodeId the symbol
 * @param classId a class from {@code node/usages} (an inner class is answered with its top-level
 *     class, like {@code class/code})
 */
public record UsagesInParams(String nodeId, String classId) {}
