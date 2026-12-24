package forja.protocol;

import java.util.List;

/**
 * A resource file (S2-10), shown one of three ways. Its content is never interpreted: the app shows
 * text as text and an image as an image, never as HTML (RNF-18).
 *
 * @param nodeId the file's node id
 * @param type a {@link ResourceType}
 * @param size its size in the APK, uncompressed, in bytes; for a {@code res/values} file jadx makes
 *     from the table, the length of its text
 * @param show {@code text}, {@code image}, {@code hermes} (Hermes bytecode, to be asked for with
 *     {@code hermes/content}) or {@code file} (what it is, its size: binaries, and files over the
 *     limits)
 * @param tooLarge whether it is shown as a file because it is over the limit for its kind
 * @param language for text: {@code xml}, {@code json} or {@code plain}; {@code null} otherwise
 * @param code for text, the text; {@code null} otherwise
 * @param annotations for text, the classes of the project it names (the Manifest's components),
 *     sorted by {@code start}; empty otherwise
 * @param mime for an image, its media type ({@code image/png}); {@code null} otherwise
 * @param data for an image, its bytes in base64; {@code null} otherwise
 * @param apkPath where the file is in the APK, when that is not its path in the tree: R8 shortens
 *     the names ({@code res/-1.xml}) and jadx restores them from the table; {@code null} otherwise
 */
public record ResourceContentResult(
        String nodeId,
        String type,
        long size,
        String show,
        boolean tooLarge,
        String language,
        String code,
        List<CodeAnnotation> annotations,
        String mime,
        String data,
        String apkPath) {

    public static final String SHOW_TEXT = "text";
    public static final String SHOW_IMAGE = "image";
    public static final String SHOW_FILE = "file";
    public static final String SHOW_HERMES = "hermes";
}
