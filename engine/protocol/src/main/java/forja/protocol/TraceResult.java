package forja.protocol;

import java.util.List;

/**
 * Answer of {@code trace/start} and {@code trace/more}: the whole graph so far.
 *
 * @param trace the number to go on with
 * @param done whether there is nothing left to follow
 */
public record TraceResult(int trace, List<TraceNode> nodes, List<TraceEdge> edges, boolean done) {}
