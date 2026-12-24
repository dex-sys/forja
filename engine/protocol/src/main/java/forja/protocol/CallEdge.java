package forja.protocol;

import java.util.List;

/**
 * @param from the index in the nodes of the function that calls
 * @param to the index of the one it calls
 * @param kind {@code call}, or {@code implementation}: {@code from} is abstract and {@code to} runs
 *     in its place
 * @param certain whether the call can run no other function
 * @param through when the call names another function than {@code to} (an interface's, a parent's),
 *     that one, as {@code Owner.name}; else null
 * @param places where the calls are, at most 20; none for an implementation
 */
public record CallEdge(
        int from, int to, String kind, boolean certain, String through, List<TracePoint> places) {

    public static final String CALL = "call";
    public static final String IMPLEMENTATION = "implementation";
}
