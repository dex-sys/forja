package forja.protocol;

import java.util.Set;

/**
 * How jadx decompiles a project, chosen by the user when it opens (S3-07).
 *
 * @param deobfuscation gives names of their own to the classes, methods and fields whose name is
 *     very short, very long or repeated; never to the packages
 * @param commentsLevel what jadx says of its own work in the code: one of {@link #COMMENTS_LEVELS},
 *     each with those before it
 * @param showInconsistentCode shows jadx's best attempt at the methods it could not fully decompile
 */
public record JadxOptions(
        boolean deobfuscation, String commentsLevel, boolean showInconsistentCode) {

    public static final Set<String> COMMENTS_LEVELS = Set.of("error", "warn", "info", "debug");

    /** Like jadx-gui, but for the methods it could not fully decompile: their code is shown. */
    public static final JadxOptions DEFAULTS = new JadxOptions(false, "info", true);

    public boolean isValid() {
        return commentsLevel != null && COMMENTS_LEVELS.contains(commentsLevel);
    }
}
