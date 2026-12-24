package forja.protocol;

/** A name the user gave: of {@code renames/set}. {@code node} is as in {@code node/rename}. */
public record RenameEntry(String node, String name) {}
