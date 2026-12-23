package forja.protocol;

import java.util.List;

/**
 * Answer of {@code trace/start}, {@code trace/more} and {@code trace/expand}: the whole graph so
 * far.
 *
 * @param trace the number to go on with
 * @param done whether there is nothing left to follow
 * @param limit the most functions it may have
 */
public record TraceResult(
        int trace, List<TraceNode> nodes, List<TraceEdge> edges, boolean done, int limit) {}
