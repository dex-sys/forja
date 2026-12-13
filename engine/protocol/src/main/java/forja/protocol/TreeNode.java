package forja.protocol;

/**
 * A node of the package and class tree.
 *
 * @param id node id (see {@link NodeIds})
 * @param kind a {@link NodeKind}: package, class, interface, enum, annotation or record
 * @param name display name; compacted packages join their segments ({@code com.example}). Empty for
 *     the default package, which the app names with its own strings
 * @param hasChildren whether {@code tree/children} returns anything for it
 */
public record TreeNode(String id, String kind, String name, boolean hasChildren) {}
