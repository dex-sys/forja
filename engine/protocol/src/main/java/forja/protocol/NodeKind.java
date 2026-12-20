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
}
