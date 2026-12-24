package forja.protocol;

import java.util.List;

/**
 * Answer of {@code class/calls}: the calls of and to the functions of a class (S2-18).
 *
 * @param nodes first the class's own functions, in the order of its code, then the ones of other
 *     classes that call them or are called by them
 * @param edges only those with an end in the class
 * @param left functions left out by the size limit; 0 when the graph is whole
 * @param partial there were more callers than could be read
 */
public record ClassCallsResult(
        String classId, List<CallNode> nodes, List<CallEdge> edges, int left, boolean partial) {}
