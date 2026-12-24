package forja.protocol;

/**
 * A symbol in decompiled code. On the wire it is a compact tuple {@code [start, end, kind, nodeId,
 * declaration]}, with {@code renameId} after them for the ones that have it.
 *
 * @param start offset of its first char (UTF-16 index, the same in Java and JavaScript)
 * @param end offset after its last char
 * @param kind a {@link NodeKind}: package, class, method, field, constant or local
 * @param nodeId the symbol it names (see {@link NodeIds})
 * @param declaration whether this is where the symbol is declared, not a use of it
 * @param renameId of a parameter or local variable that can be renamed, what {@code node/rename}
 *     takes: unlike {@code nodeId}, it stays when the code changes; null otherwise
 */
public record CodeAnnotation(
        int start, int end, String kind, String nodeId, boolean declaration, String renameId) {
    public CodeAnnotation(int start, int end, String kind, String nodeId, boolean declaration) {
        this(start, end, kind, nodeId, declaration, null);
    }
}
