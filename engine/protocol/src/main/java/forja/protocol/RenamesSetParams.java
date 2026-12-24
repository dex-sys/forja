package forja.protocol;

import java.util.List;

/**
 * Params of {@code renames/set}: all the names the user gave, replacing those there were. Also of
 * {@code renames/check}, which only looks at them.
 */
public record RenamesSetParams(List<RenameEntry> renames) {
    public static final int MAX_RENAMES = 10_000;
}
