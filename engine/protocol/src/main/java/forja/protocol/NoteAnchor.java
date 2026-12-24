package forja.protocol;

/**
 * What a note is tied to (S3-05): a class, method or field by its raw id, and the address of an
 * instruction of that method, or null for the declaration itself. Nothing else about its place is
 * kept: the address does not change with jadx's version or options, nor between Java and smali.
 */
public record NoteAnchor(String node, Integer offset) {}
