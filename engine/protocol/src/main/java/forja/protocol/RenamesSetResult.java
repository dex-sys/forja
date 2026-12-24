package forja.protocol;

import java.util.List;

/** Answer of {@code renames/set}. */
public record RenamesSetResult(List<RenameRefused> refused) {}
