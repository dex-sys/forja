package forja.protocol;

/**
 * A node of the package and class tree.
 *
 * @param id node id (see {@link NodeIds})
 * @param kind a {@link NodeKind}: package, class, interface, enum, annotation or record
 * @param name display name; compacted packages join their segments ({@code com.example}). Empty for
 *     the default package, which the app names with its own strings
 * @param hasChildren whether {@code tree/children} returns anything for it
 * @param classes for a package, the top-level classes in it and in its subpackages; {@code null}
 *     for a class
 */
public record TreeNode(String id, String kind, String name, boolean hasChildren, Integer classes) {

    /** A class node, which has no class count. */
    public TreeNode(String id, String kind, String name, boolean hasChildren) {
        this(id, kind, name, hasChildren, null);
    }
}
