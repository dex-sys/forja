package forja.protocol;

import java.util.List;

/**
 * Params of {@code method/calls} (S2-19).
 *
 * @param shown the ids of the functions on screen, at most 500
 * @param open the one of them to open, or null for only the calls and counts of {@code shown}
 * @param way {@code callers} or {@code callees}: which to add of {@code open}
 * @param more how many to add at most, up to 100
 */
public record MethodCallsParams(List<String> shown, String open, String way, int more) {

    public static final String CALLERS = "callers";
    public static final String CALLEES = "callees";
}
