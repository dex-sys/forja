package forja.protocol;

/**
 * Why a rename was not done. The reason is a stable code the app translates.
 *
 * @param reason one of the constants
 * @param detail who has the name ({@code taken}, a node id or renameId) or the class outside the
 *     APK ({@code outsideTheApk}); null otherwise
 */
public record RenameRefusal(String reason, String detail) {
    public static final String NOT_AN_IDENTIFIER = "notAnIdentifier";
    public static final String RESERVED_WORD = "reservedWord";
    public static final String TAKEN = "taken";
    public static final String OUTSIDE_THE_APK = "outsideTheApk";
    public static final String CONSTRUCTOR = "constructor";
    public static final String UNKNOWN = "unknown";
    public static final String NOT_RENAMABLE = "notRenamable";

    /** The longest name a rename takes, in UTF-16 chars. */
    public static final int MAX_NAME = 200;
}
