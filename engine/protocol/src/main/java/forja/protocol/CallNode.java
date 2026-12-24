package forja.protocol;

import java.util.List;

/**
 * A function of a call graph (S2-18).
 *
 * @param kind {@code method}, {@code constructor} or {@code initializer}, as {@link TraceNode}
 * @param name as the code writes it; a constructor's is its class's
 * @param owner its class, with the ones around it: {@code Outer.Inner}
 * @param params the types of its parameters, {@code (Bundle, int)}
 * @param classId the class that declares it, the innermost one
 * @param library Android, Java or a library known by its name
 * @param inApp whether it is in the APK
 * @param implementations how many functions a call to it may run, when they are too many to be in
 *     the graph; else 0
 * @param notes {@code native}, {@code abstract}, {@code reflection} (it calls by reflection),
 *     {@code dynamic} (it has a call linked when it runs), {@code unreadable}, {@code
 *     outsideCaller} (Android or a library may call it), {@code shared} (a call may run it that no
 *     edge says: it names a function with too many implementations, this one of them), {@code cut}
 *     (it has calls whose other end the size limit left out), {@code fromJavaScript} (JavaScript
 *     may call it, in a React Native app) and {@code toJavaScript} (it calls JavaScript)
 * @param callers how many other functions call it, or -1 if not counted: {@code class/calls} does
 *     not count, and {@code method/calls} answers without it when it would take too long
 * @param callees how many other functions it calls, the same way
 */
public record CallNode(
        String id,
        String kind,
        String name,
        String owner,
        String packageName,
        String params,
        String classId,
        boolean library,
        boolean inApp,
        int implementations,
        List<String> notes,
        int callers,
        int callees) {

    public static final String NATIVE = "native";
    public static final String ABSTRACT = "abstract";
    public static final String REFLECTION = "reflection";
    public static final String DYNAMIC = "dynamic";
    public static final String UNREADABLE = "unreadable";
    public static final String OUTSIDE_CALLER = "outsideCaller";
    public static final String SHARED = "shared";
    public static final String CUT = "cut";
    public static final String FROM_JAVASCRIPT = "fromJavaScript";
    public static final String TO_JAVASCRIPT = "toJavaScript";
}
