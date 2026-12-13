package forja.protocol;

/**
 * Builds and reads node ids. Ids use the original (raw) names, so they survive renames and restarts
 * and match what Frida needs at runtime:
 *
 * <ul>
 *   <li>package: {@code pkg:com.example} ({@code pkg:} for the default package)
 *   <li>class: {@code Lcom/example/Main;} (inner: {@code Lcom/example/Main$Inner;})
 *   <li>method: {@code Lcom/example/Main;->run(ILjava/lang/String;)V}
 *   <li>field: {@code Lcom/example/Main;->count:I}
 *   <li>local variable: {@code local:<offset of its declaration in the same code>}
 * </ul>
 */
public final class NodeIds {
    private NodeIds() {}

    public static final String PACKAGE_PREFIX = "pkg:";
    public static final String LOCAL_PREFIX = "local:";

    public static String ofPackage(String rawDottedName) {
        return PACKAGE_PREFIX + rawDottedName;
    }

    /** {@code com.example.Main$Inner} → {@code Lcom/example/Main$Inner;}. */
    public static String ofClass(String rawDottedName) {
        return "L" + rawDottedName.replace('.', '/') + ";";
    }

    /**
     * {@code memberShortId} is {@code name(args)ret} for methods and {@code name:type} for fields.
     */
    public static String ofMember(String classId, String memberShortId) {
        return classId + "->" + memberShortId;
    }

    public static String ofLocal(int declarationOffset) {
        return LOCAL_PREFIX + declarationOffset;
    }

    public static boolean isPackage(String id) {
        return id.startsWith(PACKAGE_PREFIX);
    }

    public static boolean isClass(String id) {
        return id.length() > 2 && id.charAt(0) == 'L' && id.endsWith(";") && !id.contains("->");
    }

    /** {@code pkg:com.example} → {@code com.example}. */
    public static String packageName(String packageId) {
        return packageId.substring(PACKAGE_PREFIX.length());
    }
}
