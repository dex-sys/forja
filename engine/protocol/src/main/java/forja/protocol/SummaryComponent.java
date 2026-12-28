package forja.protocol;

/**
 * A component other apps can reach, or that may be (S2-14).
 *
 * @param kind {@code activity}, {@code activity-alias}, {@code service}, {@code receiver} or {@code
 *     provider}
 * @param name its full name, with the class's original name
 * @param classId the class it runs (an alias, its target's); {@code null} if not in the APK
 * @param target of an alias, the activity it opens; else {@code null}
 * @param why one of the constants below
 * @param exported the attribute as written; {@code null} without one
 * @param permission what an app needs to reach it; {@code null} if nothing
 * @param readPermission of a provider, when it is not the one to write
 * @param writePermission likewise
 * @param enabled the attribute as written, unless it is {@code true}; else {@code null}
 */
public record SummaryComponent(
        String kind,
        String name,
        String classId,
        String target,
        String why,
        String exported,
        String permission,
        String readPermission,
        String writePermission,
        String enabled) {

    /** The Manifest says so. */
    public static final String DECLARED = "declared";

    /** It says nothing, and it has an intent filter. */
    public static final String FILTER = "filter";

    /** A provider that says nothing, in an APK for Android 4.1 or earlier. */
    public static final String OLD_PROVIDER = "oldProvider";

    /**
     * The attribute is a reference, so it depends on the device; or, without it, a provider's
     * target is not known.
     */
    public static final String UNKNOWN = "unknown";
}
