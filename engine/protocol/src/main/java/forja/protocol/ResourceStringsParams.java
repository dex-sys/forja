package forja.protocol;

/**
 * Params of {@code resource/strings} (S2-11).
 *
 * @param locale the qualifier of a {@code res/values} folder ({@code es}, {@code pt-rBR}); {@code
 *     ""} for the default values
 * @param from the first row wanted: a long table comes a slice at a time
 */
public record ResourceStringsParams(String locale, int from) {}
