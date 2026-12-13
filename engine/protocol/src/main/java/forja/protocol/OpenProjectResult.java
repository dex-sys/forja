package forja.protocol;

import java.util.List;

/** Result of {@code project/open}: the summary and the first level of the tree. */
public record OpenProjectResult(ProjectSummary project, List<TreeNode> roots) {}
