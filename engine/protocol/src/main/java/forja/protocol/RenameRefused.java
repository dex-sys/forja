package forja.protocol;

/** A rename of {@code renames/set} that was not done; {@code reason} as in RenameRefusal. */
public record RenameRefused(String node, String reason) {}
