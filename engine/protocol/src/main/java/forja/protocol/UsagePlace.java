package forja.protocol;

import java.util.List;

/**
 * One use of a symbol in a class's code.
 *
 * @param start offset of the name in the code of {@code class/code} for the same class
 * @param end offset just after it
 * @param line its line, from 1
 * @param text the line, without its indentation, cut around the name if it is very long
 * @param from where the name starts in {@code text}
 * @param to where it ends in {@code text}
 * @param oddNames in a line of Java, where the names with non-ASCII characters are in {@code text},
 *     outside strings, chars and comments (S2-21); null if none
 */
public record UsagePlace(
        int start, int end, int line, String text, int from, int to, List<Range> oddNames) {}
