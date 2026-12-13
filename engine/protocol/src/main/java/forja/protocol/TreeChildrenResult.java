package forja.protocol;

import java.util.List;

/** Children of a tree node: subpackages first, then classes, each group sorted by name. */
public record TreeChildrenResult(List<TreeNode> children) {}
