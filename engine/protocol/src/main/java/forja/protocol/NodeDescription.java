package forja.protocol;

/**
 * A class, method or field as the app names it.
 *
 * @param kind a {@link NodeKind}, or {@code constructor} or {@code initializer}
 * @param name jadx's name; a constructor's is its class's
 * @param owner the class it is declared in ({@code Outer.Inner}); a class's own for itself
 * @param classId the top-level class whose code holds it
 * @param top that class's name
 * @param pkg that class's package
 * @param params a method's parameter types, {@code (int, String)}
 * @param order its place among those of its top-level class, as they are declared
 * @param signature its declaration on one line, for a person to read: modifiers, types without
 *     their package and the class of a member (S2-13)
 */
public record NodeDescription(
        String id,
        String kind,
        String name,
        String owner,
        String classId,
        String top,
        String pkg,
        String params,
        int order,
        String signature) {}
