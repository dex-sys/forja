package forja.protocol;

import java.util.List;

/**
 * Result of {@code node/usagesIn}.
 *
 * @param classId the top-level class whose code was searched
 * @param places in the order of the code; empty if jadx listed the class but its code does not name
 *     the symbol (a use jadx inlined, say)
 */
public record UsagesInResult(String classId, List<UsagePlace> places) {}
