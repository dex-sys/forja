package forja.protocol;

import java.util.List;

/**
 * The matches of a {@code search/text} in one class or file.
 *
 * @param index its place in the search order
 * @param node the class or the file
 * @param places the first matches, with offsets in the text of {@code class/code} or {@code
 *     resource/content}; in a Hermes file, rows of its tables (see {@link UsagePlace#table})
 * @param count all the matches, not only those in {@code places} (counting stops at 10,000)
 */
public record SearchGroup(int index, TreeNode node, List<UsagePlace> places, int count) {}
