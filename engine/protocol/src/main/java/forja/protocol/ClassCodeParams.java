package forja.protocol;

/**
 * Params of {@code class/code} and {@code class/smali}. Inner classes are answered with their
 * top-level class.
 *
 * @param progressToken token for {@code $/progress}, or {@code null}; only {@code class/code},
 *     whose reports carry a percentage, and only once it has taken a moment
 */
public record ClassCodeParams(String classId, String progressToken) {

    public ClassCodeParams(String classId) {
        this(classId, null);
    }
}
