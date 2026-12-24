package forja.protocol;

/**
 * A React Native APK (S3-14).
 *
 * @param bundle the node of its JavaScript bundle; null if none was found
 * @param kind {@link #HERMES}, {@link #JAVASCRIPT} or {@link #UNKNOWN}; null without a bundle
 * @param version of the Hermes bytecode
 */
public record ReactNative(String bundle, String kind, Integer version) {
    public static final String HERMES = "hermes";
    public static final String JAVASCRIPT = "javascript";
    public static final String UNKNOWN = "unknown";
}
