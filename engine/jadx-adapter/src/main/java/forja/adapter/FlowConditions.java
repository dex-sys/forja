package forja.adapter;

import forja.protocol.FlowBlock;
import forja.protocol.FlowEdge;
import forja.protocol.FlowLine;
import forja.protocol.TracePlaceResult;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.jetbrains.annotations.Nullable;

/**
 * What the condition a block shows is worth on each way of its {@code if} ({@link FlowEdge#holds}).
 * In smali it is the jump's. In Java jadx writes it as it likes, often the other way round, so it
 * is told by where each way lands: inside the body of the statement, or out of it. What cannot be
 * told stays null: a wrong "yes" is worse than none.
 */
final class FlowConditions {

    private final List<FlowBlock> blocks;
    private final List<List<FlowEdge>> from = new ArrayList<>();
    private final @Nullable String code;

    /** The edges that reach each block. */
    private final int[] arrivals;

    /** Blocks were left out, and with them edges: none is known to be reached one way only. */
    private final boolean cut;

    private FlowConditions(
            List<FlowBlock> blocks, List<FlowEdge> edges, boolean cut, @Nullable String code) {
        this.blocks = blocks;
        this.cut = cut;
        this.arrivals = new int[blocks.size()];
        this.code = code;
        for (int b = 0; b < blocks.size(); b++) from.add(new ArrayList<>(2));
        for (FlowEdge e : edges) {
            from.get(e.from()).add(e);
            arrivals[e.to()]++;
        }
    }

    /**
     * The edges, with {@code holds} where it can be told.
     *
     * @param cut blocks were left out by the size limit
     * @param code the class's Java; null in the smali view
     */
    static List<FlowEdge> of(
            List<FlowBlock> blocks, List<FlowEdge> edges, boolean cut, @Nullable String code) {
        var conditions = new FlowConditions(blocks, edges, cut, code);
        var out = new ArrayList<FlowEdge>(edges.size());
        for (List<FlowEdge> leaving : conditions.from) out.addAll(conditions.tell(leaving));
        return out;
    }

    private static boolean isBranch(FlowEdge e) {
        return e.kind().equals(FlowEdge.TAKEN) || e.kind().equals(FlowEdge.NOT_TAKEN);
    }

    /** The edges that leave one block. */
    private List<FlowEdge> tell(List<FlowEdge> leaving) {
        List<FlowEdge> ways = leaving.stream().filter(FlowConditions::isBranch).toList();
        if (ways.isEmpty()) return leaving;
        FlowBlock block = blocks.get(ways.getFirst().from());
        Boolean[] holds = new Boolean[ways.size()];
        if (block.more() > 0) {
            // Cut short: its condition, the last of it, is not shown.
        } else if (!showsJava(block)) {
            for (int i = 0; i < holds.length; i++) {
                holds[i] = ways.get(i).kind().equals(FlowEdge.TAKEN);
            }
        } else if (block.lines().stream().filter(l -> opens(l.text())).count() < 2) {
            // Several: jadx wrote the block's code in several places, and which body is it?
            int[] body = body(block.lines().getLast());
            if (body != null) holds = java(ways, body);
        }
        var out = new ArrayList<>(leaving);
        for (int i = 0; i < holds.length; i++) {
            FlowEdge e = ways.get(i);
            out.set(
                    out.indexOf(e),
                    new FlowEdge(e.from(), e.to(), e.kind(), e.labels(), e.back(), holds[i]));
        }
        return out;
    }

    /** Where a way lands, as to the body of a statement. */
    private enum Lands {
        IN,
        OUT,
        /** On a shared exit, one of whose copies jadx wrote in the body. */
        MAYBE_IN,
        UNKNOWN
    }

    private Boolean[] java(List<FlowEdge> ways, int[] body) {
        var holds = new Boolean[ways.size()];
        List<Lands> lands = ways.stream().map(e -> lands(e.to(), body)).toList();
        int in = lands.indexOf(Lands.IN);
        if (in >= 0) {
            if (in != lands.lastIndexOf(Lands.IN)) return holds;
            holds[in] = true;
            for (int i = 0; i < holds.length; i++) {
                if (lands.get(i) == Lands.OUT) holds[i] = false;
            }
        } else if (ways.size() == 2) {
            for (int i = 0; i < 2; i++) {
                if (lands.get(1 - i) == Lands.OUT && lands.get(i) == Lands.MAYBE_IN) {
                    holds[i] = true;
                    holds[1 - i] = false;
                } else if (isShortCircuit(ways.get(i).to(), ways.get(1 - i).to(), body)) {
                    holds[i] = false;
                }
            }
        }
        return holds;
    }

    /**
     * The first condition of an {@code a && b}: its way {@code out} is where the whole condition
     * fails. It is so when {@code out} has Java of its own out of the body, and the other way goes
     * through blocks with none, the rest of the condition, to the body and to that same block.
     */
    private boolean isShortCircuit(int out, int other, int[] body) {
        if (!showsJava(blocks.get(out)) || lands(out, body) != Lands.OUT || !isCondition(other)) {
            return false;
        }
        boolean shared = false;
        boolean reaches = false;
        var seen = new HashSet<Integer>();
        var todo = new ArrayDeque<Integer>();
        todo.add(other);
        while (!todo.isEmpty()) {
            int b = todo.poll();
            if (!seen.add(b)) continue;
            for (FlowEdge e : from.get(b)) {
                if (!isBranch(e)) continue;
                if (e.to() == out) shared = true;
                else if (isCondition(e.to())) todo.add(e.to());
                else reaches |= lands(e.to(), body) == Lands.IN;
            }
        }
        return shared && reaches;
    }

    /** An {@code if} with no Java of its own. */
    private boolean isCondition(int block) {
        return !showsJava(blocks.get(block))
                && from.get(block).stream().anyMatch(FlowConditions::isBranch);
    }

    private static boolean showsJava(FlowBlock block) {
        return !block.lines().isEmpty()
                && block.lines().getFirst().view().equals(TracePlaceResult.JAVA);
    }

    /**
     * Where the first Java that runs from a block is: its own, or that of the ones that follow with
     * no other way to go.
     *
     * <p>jadx copies a {@code return} or a {@code throw} that several ways lead to into the places
     * they come from, and marks every copy with its address: such a line does not say where the way
     * lands.
     */
    private Lands lands(int block, int[] body) {
        var seen = new HashSet<Integer>();
        boolean shared = cut;
        int b = block;
        while (seen.add(b)) {
            shared |= arrivals[b] > 1;
            if (showsJava(blocks.get(b))) return lands(blocks.get(b), shared, body);
            List<FlowEdge> on =
                    from.get(b).stream().filter(e -> !e.kind().equals(FlowEdge.EXCEPTION)).toList();
            if (on.size() != 1 || !on.getFirst().kind().equals(FlowEdge.NEXT)) break;
            b = on.getFirst().to();
        }
        return Lands.UNKNOWN;
    }

    private static Lands lands(FlowBlock block, boolean shared, int[] body) {
        Set<String> copied = repeated(block.lines());
        var sure = EnumSet.noneOf(Lands.class); // where the lines that can be trusted are
        boolean inside = false;
        boolean copyOutside = false;
        for (FlowLine line : block.lines()) {
            boolean in = within(line.start(), body);
            inside |= in;
            if (shared && isExit(line.text())) continue;
            if (!copied.contains(line.text())) sure.add(in ? Lands.IN : Lands.OUT);
            else copyOutside |= !in;
        }
        if (sure.size() == 1) return sure.iterator().next();
        if (!sure.isEmpty()) return Lands.UNKNOWN; // some in and some out
        if (inside) return Lands.MAYBE_IN;
        return copyOutside ? Lands.OUT : Lands.UNKNOWN; // every copy is out
    }

    /**
     * The lines a block shows more than once: jadx writes some code in several places, each marked
     * with the same addresses.
     */
    private static Set<String> repeated(List<FlowLine> lines) {
        var seen = new HashSet<String>();
        var out = new HashSet<String>();
        for (FlowLine line : lines) if (!seen.add(line.text())) out.add(line.text());
        return out;
    }

    private static boolean isExit(String line) {
        return line.startsWith("return") || line.startsWith("throw ");
    }

    private static boolean within(int pos, int[] body) {
        return pos >= body[0] && pos < body[1];
    }

    /** Whether a line shows the condition of a statement and opens its body. */
    private static boolean opens(String text) {
        boolean shows =
                text.startsWith("if (")
                        || text.startsWith("} else if (")
                        || text.startsWith("while (") && !text.startsWith("while (true)")
                        || text.startsWith("for (")
                                && !text.contains("; ;") // no condition
                                && !text.startsWith("for (;;)");
        return shows && text.endsWith("{");
    }

    /**
     * The body of the statement whose condition {@code line} shows, as {from, to}: the lines after
     * it indented more than it. Null for a line with no such condition and body.
     */
    private int @Nullable [] body(FlowLine line) {
        if (!opens(line.text())) return null;
        int indent = line.start() - (code.lastIndexOf('\n', line.start()) + 1);
        int nl = code.indexOf('\n', line.start());
        if (nl < 0) return null;
        int at = nl + 1;
        while (at < code.length()) {
            int end = code.indexOf('\n', at);
            if (end < 0) end = code.length();
            int first = at;
            while (first < end && Character.isWhitespace(code.charAt(first))) first++;
            if (first < end && first - at <= indent) break;
            at = end + 1;
        }
        return new int[] {nl + 1, at};
    }
}
