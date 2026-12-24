package forja.protocol;

import java.util.List;

/**
 * What the Manifest says of the APK (S2-14), as facts: result of {@code apk/summary}. The texts are
 * the APK's, cut at 500 characters.
 *
 * @param status one of the constants below; without a Manifest to read, the rest is empty
 * @param packageName, versionName, versionCode, minSdk, targetSdk as written; {@code null} if not
 * @param target the API level the defaults are for: the target, or the minimum, or 1
 * @param cleartext whether it may use HTTP without TLS
 * @param networkSecurityConfig the file that rules it from Android 7; {@code null} without one
 * @param components the exported ones and those that cannot be told; at most 2,000
 * @param permissionsLeft how many more there are than the limit lets in
 */
public record ApkSummaryResult(
        String status,
        String packageName,
        String versionName,
        String versionCode,
        String minSdk,
        String targetSdk,
        int target,
        SummarySetting debuggable,
        SummarySetting allowBackup,
        SummarySetting cleartext,
        String networkSecurityConfig,
        List<SummaryPermission> permissions,
        List<SummaryComponent> components,
        int permissionsLeft,
        int componentsLeft) {

    public static final String OK = "ok";

    /** The XML is broken: it has what comes before. */
    public static final String PARTIAL = "partial";

    /** The APK has no Manifest. */
    public static final String NONE = "none";

    public static final String TOO_LARGE = "tooLarge";
    public static final String UNREADABLE = "unreadable";

    /** Without a Manifest to read. */
    public static ApkSummaryResult without(String status) {
        return new ApkSummaryResult(
                status, null, null, null, null, null, 1, null, null, null, null, List.of(),
                List.of(), 0, 0);
    }
}
