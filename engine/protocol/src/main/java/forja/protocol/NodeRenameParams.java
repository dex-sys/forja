package forja.protocol;

/**
 * Params of {@code node/rename}.
 *
 * @param nodeId a class, method or field, or the {@code renameId} of a parameter or local variable
 * @param name the new name; null goes back to the one it had before the user renamed it
 */
public record NodeRenameParams(String nodeId, String name) {}
