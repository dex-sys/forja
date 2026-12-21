package forja.protocol;

/**
 * A node of the package and class tree.
 *
 * @param id node id (see {@link NodeIds})
 * @param kind a {@link NodeKind}: package, class, interface, enum, annotation or record; for a
 *     member of a class, method, field or constant
 * @param name display name; compacted packages join their segments ({@code com.example}). Empty for
 *     the default package, which the app names with its own strings. A constructor has its class's
 *     name, a static initializer {@code <clinit>}
 * @param hasChildren whether {@code tree/children} returns anything for it
 * @param classes for a package, the top-level classes in it and in its subpackages; for a folder of
 *     resources (S2-10), the files in it and in its subfolders; {@code null} otherwise
 * @param params for a method, the types of its parameters, {@code (Bundle, int)}; {@code null}
 *     otherwise
 * @param type for a method, its return type ({@code null} for a constructor); for a field, its
 *     type; for a resource file (S2-10), a {@link ResourceType}; {@code null} otherwise
 * @param synthetic {@code true} for a member the compiler made (synthetic or bridge), which jadx
 *     usually leaves out of the code; {@code null} otherwise
 */
public record TreeNode(
        String id,
        String kind,
        String name,
        boolean hasChildren,
        Integer classes,
        String params,
        String type,
        Boolean synthetic) {

    /** A package node. */
    public TreeNode(String id, String kind, String name, boolean hasChildren, Integer classes) {
        this(id, kind, name, hasChildren, classes, null, null, null);
    }

    /** A class node, which has no class count. */
    public TreeNode(String id, String kind, String name, boolean hasChildren) {
        this(id, kind, name, hasChildren, null);
    }
}
