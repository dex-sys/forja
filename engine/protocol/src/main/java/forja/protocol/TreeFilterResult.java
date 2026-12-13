package forja.protocol;

import java.util.List;

/**
 * Result of {@code tree/filter}: the tree pruned to the classes whose name matches.
 *
 * @param roots the roots kept, in tree order
 * @param matches how many classes match in all, including those beyond the limit
 * @param truncated whether matches beyond the limit were left out
 */
public record TreeFilterResult(List<FilterNode> roots, int matches, boolean truncated) {}
