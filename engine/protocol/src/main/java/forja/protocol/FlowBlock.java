package forja.protocol;

import java.util.List;

/**
 * Instructions that run one after another (one that throws leaves half way, through an {@link
 * FlowEdge#EXCEPTION} edge).
 *
 * @param offset the address of its first instruction, in code units
 * @param lines its code, by position
 * @param more lines left out of a very long block
 * @param exit it ends in a return or a throw
 */
public record FlowBlock(int offset, List<FlowLine> lines, int more, boolean exit) {}
