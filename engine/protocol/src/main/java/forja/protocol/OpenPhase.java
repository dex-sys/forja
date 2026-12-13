package forja.protocol;

/**
 * Phases of {@code project/open}, sent as the {@code message} of its {@code $/progress} reports.
 * They are codes, not text: the app shows them with its own strings (RNF-09b).
 */
public final class OpenPhase {
    private OpenPhase() {}

    /** Reading the file to fingerprint it (SHA-256). */
    public static final String READING = "reading";

    /** jadx loads the classes: the long phase, which cannot be interrupted (spike S1-03). */
    public static final String LOADING = "loading";

    /** Building the package tree. */
    public static final String INDEXING = "indexing";
}
