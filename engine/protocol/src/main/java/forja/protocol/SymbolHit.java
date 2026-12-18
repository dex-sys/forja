package forja.protocol;

import java.util.List;

/**
 * A class, method or field that matches a {@code symbols/search}.
 *
 * @param id its node id, as the code's annotations name it
 * @param kind a class kind of {@link NodeKind}, or {@code method}, {@code field} or {@code
 *     constant}
 * @param name its name in the code (jadx's, if it renamed it)
 * @param original its name in the APK when jadx renamed it; else {@code null}
 * @param detail a method's parameter types, {@code (int, String)}; a field's type; {@code null} for
 *     a class
 * @param owner a member's class, a class's package, as the code names them ({@code ""}: the default
 *     package)
 * @param classId the class to open for it: itself, or the class that declares the member
 * @param marks the positions of the query's letters, in {@code name}, or in {@code original} with
 *     {@code byOriginal}
 * @param byOriginal it matched by its original name only
 */
public record SymbolHit(
        String id,
        String kind,
        String name,
        String original,
        String detail,
        String owner,
        String classId,
        List<Integer> marks,
        boolean byOriginal) {}
