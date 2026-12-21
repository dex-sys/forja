package forja.protocol;

/** Values of the {@code kind} of tree nodes and code annotations. */
public final class NodeKind {
    private NodeKind() {}

    // Tree nodes and annotations.
    public static final String PACKAGE = "package";
    public static final String CLASS = "class";

    // Tree nodes only: the flavour of a class, for its icon.
    public static final String INTERFACE = "interface";
    public static final String ENUM = "enum";
    public static final String ANNOTATION = "annotation";
    public static final String RECORD = "record";

    // Annotations, and the members of a class in the tree (S2-20).
    public static final String METHOD = "method";
    public static final String FIELD = "field";

    /** A {@code static final} field: its id is a field id; it is coloured as a constant. */
    public static final String CONSTANT = "constant";

    /** A local variable or parameter; its node id is only valid inside the same code. */
    public static final String LOCAL = "local";

    // Tree nodes of the APK's resources (S2-10).
    /** The node that holds them all, after the packages. */
    public static final String RESOURCES = "resources";

    /** A folder of the APK ({@code res/layout}). */
    public static final String FOLDER = "folder";

    /** A file of the APK; its {@code type} says which kind (see {@link ResourceType}). */
    public static final String FILE = "file";
}
