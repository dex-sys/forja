package forja.protocol;

import java.util.List;

/**
 * A function the value goes through, or the field the trace started in (S3-16).
 *
 * @param kind {@code method}, {@code constructor}, {@code initializer} or {@code field}
 * @param name as the code writes it; a constructor's is its class's
 * @param owner its class, with the ones around it: {@code Outer.Inner}
 * @param packageName the class's package
 * @param params the types of a function's parameters, {@code (Bundle, int)}
 * @param library not looked into: Android, Java or a library known by its name
 * @param origin where the trace started
 * @param enter where the value comes into it; null for one not looked into
 * @param cuts why the value is not followed further from here, if it is not
 */
public record TraceNode(
        String id,
        String kind,
        String name,
        String owner,
        String packageName,
        String params,
        boolean library,
        boolean origin,
        TracePoint enter,
        List<Cut> cuts) {

    public static final String METHOD = "method";
    public static final String CONSTRUCTOR = "constructor";
    public static final String INITIALIZER = "initializer";
    public static final String FIELD = "field";

    /**
     * @param why {@code limit}, {@code manyTargets}, {@code manyUsers}, {@code native}, {@code
     *     unreadable}, {@code noImplementation}, {@code noCallers}, {@code outsideCaller}, {@code
     *     reflection}, {@code dynamic}, {@code thrown}, {@code outsideField} or {@code
     *     neverWritten}
     * @param count how many were left out, where it can be counted; else 1
     */
    public record Cut(String why, int count) {}
}
