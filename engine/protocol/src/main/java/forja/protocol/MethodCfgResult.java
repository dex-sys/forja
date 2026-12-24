package forja.protocol;

import java.util.List;

/**
 * Answer of {@code method/cfg}: the flow graph of a method, from its bytecode.
 *
 * @param view the view asked for; a block may still be in smali, see {@link FlowLine#view}
 * @param classId the top-level class whose code the positions of the lines are in
 * @param blocks the entry first, then those that can be reached from it by address, then those that
 *     cannot, by address
 * @param edges sorted by {@code from}, then by the kind, in the order {@link FlowEdge} lists them,
 *     then by {@code to}
 * @param left blocks left out by the size limit; 0 when the graph is whole
 */
public record MethodCfgResult(
        String methodId,
        String view,
        String classId,
        List<FlowBlock> blocks,
        List<FlowEdge> edges,
        int left) {}
