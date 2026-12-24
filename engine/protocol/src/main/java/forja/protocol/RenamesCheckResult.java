package forja.protocol;

import java.util.List;

/** Answer of {@code renames/check}: one for each entry, in their order. */
public record RenamesCheckResult(List<RenameCheck> checked) {}
