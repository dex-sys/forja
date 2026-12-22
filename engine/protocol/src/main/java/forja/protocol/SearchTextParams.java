package forja.protocol;

/**
 * Params of {@code search/text} (S2-07): a text in the code or in the resources, asked for by
 * slices of a fixed order of items (classes, or files), so the results arrive as they are found.
 *
 * @param query the text, or regular expression, as typed: spaces matter; at most 512 characters
 * @param scope {@link #CODE} or {@link #RESOURCES}
 * @param from the first item to search
 * @param to the item to stop before; at most 256 after {@code from}
 */
public record SearchTextParams(
        String query,
        boolean matchCase,
        boolean wholeWord,
        boolean regex,
        String scope,
        int from,
        int to) {

    /** The decompiled code of the top-level classes. */
    public static final String CODE = "code";

    /** The text files of the resources. */
    public static final String RESOURCES = "resources";
}
