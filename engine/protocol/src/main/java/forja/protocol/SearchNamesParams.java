package forja.protocol;

/**
 * Params of {@code search/names} (S2-07): the names that hold a text, not fuzzily.
 *
 * @param query the text, or regular expression, as typed: spaces matter; at most 512 characters
 * @param limit most hits to return; {@code null} for the engine's default
 */
public record SearchNamesParams(
        String query, boolean matchCase, boolean wholeWord, boolean regex, Integer limit) {}
