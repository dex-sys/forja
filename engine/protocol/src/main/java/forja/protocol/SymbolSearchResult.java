package forja.protocol;

import java.util.List;

/**
 * Answer of {@code symbols/search}: the classes that match first, then the members, each best
 * first.
 *
 * @param hits at most {@code limit} of them
 * @param more more names matched than were returned
 */
public record SymbolSearchResult(List<SymbolHit> hits, boolean more) {}
