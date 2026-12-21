package forja.protocol;

import java.util.List;

/**
 * Decompiled code of a top-level class ({@code class/code}), or its smali ({@code class/smali}).
 *
 * @param classId the top-level class rendered; differs from the requested id for inner classes,
 *     whose declaration is found among the annotations
 * @param code Java source, or smali (the top-level class, then the classes inside it)
 * @param annotations symbols in the code, sorted by {@code start}
 */
public record ClassCodeResult(String classId, String code, List<CodeAnnotation> annotations) {}
