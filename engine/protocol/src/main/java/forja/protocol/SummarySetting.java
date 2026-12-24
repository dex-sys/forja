package forja.protocol;

/**
 * A yes or no of the application in the Manifest (S2-14).
 *
 * @param value {@code true} or {@code false}; anything else as it is written (a reference)
 * @param declared whether the Manifest says it, or it is Android's default for the target SDK
 */
public record SummarySetting(String value, boolean declared) {}
