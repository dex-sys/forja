package forja.protocol;

import java.util.List;

/**
 * Answer of {@code method/calls}: the calls around the functions of a graph (S2-19).
 *
 * @param nodes the functions of {@code shown}, in its order, then the new ones
 * @param edges every call among all of them
 * @param left how many more there are of what was opened
 * @param partial there were more callers of the opened one than could be read
 */
public record MethodCallsResult(
        List<CallNode> nodes, List<CallEdge> edges, int left, boolean partial) {}
