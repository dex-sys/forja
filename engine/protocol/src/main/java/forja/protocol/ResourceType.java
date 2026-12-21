package forja.protocol;

/**
 * What a resource file is (S2-10), for its icon and how it is shown: the {@code type} of its tree
 * node and of {@code resource/content}.
 */
public final class ResourceType {
    private ResourceType() {}

    public static final String MANIFEST = "manifest";

    /** An XML file: layouts, drawables, and the {@code res/values} jadx makes from the table. */
    public static final String XML = "xml";

    /** {@code resources.arsc}: its text is jadx's {@code public.xml}, every resource's id. */
    public static final String TABLE = "table";

    public static final String IMAGE = "image";
    public static final String TEXT = "text";
    public static final String JSON = "json";

    /** Dalvik code ({@code classes.dex}): its classes are in the tree above. */
    public static final String DEX = "dex";

    /** A native library ({@code lib/<abi>/*.so}). */
    public static final String NATIVE = "native";

    public static final String FONT = "font";
    public static final String ARCHIVE = "archive";

    /** Audio or video. */
    public static final String MEDIA = "media";

    /** Anything else: shown as text if it reads as text, else described. */
    public static final String OTHER = "other";
}
