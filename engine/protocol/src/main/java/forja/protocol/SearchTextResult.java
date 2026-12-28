package forja.protocol;

import java.util.List;

/**
 * Answer of {@code search/text}.
 *
 * @param groups the items of the slice that match, in order
 * @param next the first item not searched: the answer may stop before {@code to}, to arrive soon;
 *     {@code min(to, total)} when the slice is done
 * @param total the items in the scope
 * @param failed the items of this answer that could not be searched (decompile error, file too
 *     large, expression too slow)
 * @param partial the Hermes files of this answer searched only in part (S3-14): the file has more
 *     than Forja reads, or the expression was too slow
 */
public record SearchTextResult(
        List<SearchGroup> groups, int next, int total, int failed, int partial) {}
