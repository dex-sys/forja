package forja.protocol;

/**
 * Params of {@code symbols/search} (S2-05).
 *
 * @param query letters of a class, method or field name, in order (fuzzy); at most 64 characters
 * @param limit most hits to return; {@code null} for the engine's default
 */
public record SymbolSearchParams(String query, Integer limit) {}
