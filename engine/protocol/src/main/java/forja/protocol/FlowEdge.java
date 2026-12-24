package forja.protocol;

import java.util.List;

/**
 * A way from one block to another. There is one edge for each {@code from}, {@code to} and {@code
 * kind}.
 *
 * @param from its index in the blocks of the answer
 * @param to likewise
 * @param kind one of the constants here
 * @param labels for {@link #CASE}, the keys of the switch in decimal, sorted as numbers; for {@link
 *     #EXCEPTION}, the classes caught ({@code java.io.IOException}) and {@link #ANY} for a
 *     catch-all; else none
 * @param back it goes to a block that was on the way to it: it closes a loop
 * @param holds for {@link #TAKEN} and {@link #NOT_TAKEN}, whether the condition the block shows is
 *     true on this way: the bytecode often jumps when the Java condition is false. Null when the
 *     code shown does not say it, and for the other kinds
 */
public record FlowEdge(
        int from, int to, String kind, List<String> labels, boolean back, Boolean holds) {

    /** An {@code if} that jumps. */
    public static final String TAKEN = "taken";

    /** An {@code if} that goes on. */
    public static final String NOT_TAKEN = "notTaken";

    /** A {@code goto}, or simply the block that follows. */
    public static final String NEXT = "next";

    /** A case of a switch. */
    public static final String CASE = "case";

    /** A switch that goes on. */
    public static final String DEFAULT = "default";

    /** A block inside a {@code try} with an instruction that may throw, to its handler. */
    public static final String EXCEPTION = "exception";

    /** The label of a catch-all. */
    public static final String ANY = "any";
}
