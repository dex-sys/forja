package forja.protocol;

import java.util.List;

/**
 * Result of {@code node/usages}: the top-level classes whose code may use the symbol, by name. jadx
 * knows them from loading, so nothing is decompiled. The places come from {@code node/usagesIn},
 * one class at a time: the app shows them as they arrive and can stop at any point.
 *
 * @param classes class nodes, as the tree gives them
 * @param partial jadx may also have written the symbol where its lists do not say: a constant
 *     (javac copies its value into the code, and jadx writes the name back, {@code R.id.share}), or
 *     a class holding one. Only asking {@code everywhere} finds those
 */
public record UsagesResult(List<TreeNode> classes, boolean partial) {}
