package forja.protocol;

import java.util.List;

/**
 * A node of a filtered tree: the same node {@code tree/children} gives, with the part of its
 * children that leads to a match.
 *
 * @param node the tree node, unchanged
 * @param match where its name matches the query; {@code null} if it is only on the way to a match.
 *     Empty when a qualified query matches only the package part
 * @param children the children kept, in tree order
 */
public record FilterNode(TreeNode node, Range match, List<FilterNode> children) {}
