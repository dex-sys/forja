package forja.protocol;

/**
 * Answer of {@code trace/place}.
 *
 * @param classId the top-level class whose code shows it
 * @param view {@code java}, or {@code smali} if the Java leaves that function out
 */
public record TracePlaceResult(String classId, String view, UsagePlace place) {

    public static final String JAVA = "java";
    public static final String SMALI = "smali";
}
