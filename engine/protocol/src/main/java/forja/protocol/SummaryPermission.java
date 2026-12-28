package forja.protocol;

/**
 * A permission the APK asks for (S2-14).
 *
 * @param minSdk the first Android version it is asked for in; {@code null} if in all
 * @param maxSdk the last Android version it is asked for in, as written; {@code null} if in all
 */
public record SummaryPermission(String name, String minSdk, String maxSdk) {}
