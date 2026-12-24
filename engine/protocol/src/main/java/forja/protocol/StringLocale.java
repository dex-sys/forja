package forja.protocol;

/** A language of the APK: its qualifier ({@code ""} for the default) and how many rows it has. */
public record StringLocale(String id, int count) {}
