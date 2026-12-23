package forja.protocol;

/**
 * Params of {@code trace/start} (S3-16): the value to follow, as the code shows it.
 *
 * @param classId the class whose Java it is in
 * @param nodeId what the annotation there names: a local, a method called or a field; null for a
 *     call to a function outside the APK, which has none
 * @param start where that annotation, or the name called, starts in the code of {@code class/code}
 * @param limit the most functions the graph may hold; null for the engine's choice
 */
public record TraceStartParams(String classId, String nodeId, int start, Integer limit) {}
