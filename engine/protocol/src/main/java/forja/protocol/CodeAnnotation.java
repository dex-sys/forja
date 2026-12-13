package forja.protocol;

/**
 * A symbol in decompiled code. On the wire it is a compact tuple {@code [start, end, kind, nodeId,
 * declaration]}.
 *
 * @param start offset of its first char (UTF-16 index, the same in Java and JavaScript)
 * @param end offset after its last char
 * @param kind a {@link NodeKind}: package, class, method, field, constant or local
 * @param nodeId the symbol it names (see {@link NodeIds})
 * @param declaration whether this is where the symbol is declared, not a use of it
 */
public record CodeAnnotation(int start, int end, String kind, String nodeId, boolean declaration) {}
