package forja.protocol;

/**
 * Params of {@code tree/filter}.
 *
 * @param query text to look for in class names, case-insensitive. With a dot it is matched against
 *     the qualified name ({@code forja.other} keeps the classes of that package); {@code $} counts
 *     as a dot
 * @param limit most matching classes to return; {@code null} for the engine's default
 */
public record TreeFilterParams(String query, Integer limit) {}
