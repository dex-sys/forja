package forja.adapter;

import forja.protocol.FlowEdge;
import jadx.api.plugins.input.data.ICatch;
import jadx.api.plugins.input.data.ICodeReader;
import jadx.api.plugins.input.data.ITry;
import jadx.api.plugins.input.insns.InsnData;
import jadx.api.plugins.input.insns.Opcode;
import jadx.api.plugins.input.insns.custom.ISwitchPayload;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The blocks of a method's bytecode and the ways between them (S2-16). Like {@link MethodCode},
 * from jadx's input API: the instructions as the dex has them, which are the lines of its smali.
 *
 * <p>Unlike {@code MethodCode}, which takes every instruction of a {@code try} to be able to throw,
 * here only those Dalvik says may: a graph should not draw a way that is never taken.
 */
final class MethodFlow {

    private static final Logger log = LoggerFactory.getLogger(MethodFlow.class);

    /** A graph nobody can read, and a long answer. 99 % of methods have some 50 blocks. */
    static final int MAX_BLOCKS = 1_000;

    /** A box of a graph, not a listing: the whole code is in the class. */
    static final int MAX_LINES = 200;

    static final String UNREADABLE = "Its bytecode cannot be read.";

    /** The order of the edges that leave a block. */
    private static final List<String> KINDS =
            List.of(
                    FlowEdge.TAKEN,
                    FlowEdge.NOT_TAKEN,
                    FlowEdge.NEXT,
                    FlowEdge.CASE,
                    FlowEdge.DEFAULT,
                    FlowEdge.EXCEPTION);

    /**
     * @param offset the address of its first instruction
     * @param insns its instructions, as indices among all those of the method
     * @param exit it ends in a return or a throw
     */
    record Block(int offset, int[] insns, boolean exit) {}

    /** The address of every instruction, payloads included: each is a line of the smali. */
    final int[] offsets;

    /** The ones that are data, not code: in no block. */
    final BitSet payloads;

    final List<Block> blocks;
    final List<FlowEdge> edges;

    /** Blocks left out by {@link #MAX_BLOCKS}. */
    final int left;

    private MethodFlow(
            int[] offsets, BitSet payloads, List<Block> blocks, List<FlowEdge> edges, int left) {
        this.offsets = offsets;
        this.payloads = payloads;
        this.blocks = blocks;
        this.edges = edges;
        this.left = left;
    }

    /**
     * @throws NoCodeException if it has no code, or it cannot be read
     */
    static MethodFlow of(MethodNode mth) {
        ICodeReader reader = mth.getCodeReader();
        if (reader == null) throw new NoCodeException("It has no code.");
        try {
            // A copy: reading its tries moves it, and jadx or another request may be at it.
            return new Reader(reader.copy()).read();
        } catch (RuntimeException e) {
            log.warn("Cannot read the bytecode of {}", mth, e);
            throw new NoCodeException(UNREADABLE);
        }
    }

    /** An instruction; {@code target} is where a jump goes, or a switch's payload is. */
    private record Insn(int offset, Opcode op, int target) {}

    private record Switch(int[] keys, int[] targets) {}

    /** An edge before the blocks are numbered for the answer. */
    private record Way(int to, String kind, List<String> labels) {}

    private static final class Reader {
        private final ICodeReader code;
        private final List<Insn> all = new ArrayList<>();
        private final Map<Integer, Switch> switches = new HashMap<>(); // by payload's address
        private final List<Integer> real = new ArrayList<>(); // indices in all that are code
        private int[] starts; // address of each block
        private int[] firsts; // where each block starts in real, and real.size()

        Reader(ICodeReader code) {
            this.code = code;
        }

        MethodFlow read() {
            code.visitInstructions(this::add);
            var payloads = new BitSet();
            for (int i = 0; i < all.size(); i++) {
                if (isPayload(all.get(i).op)) payloads.set(i);
                else real.add(i);
            }
            if (real.isEmpty()) throw new IllegalStateException("No instructions");
            List<ITry> tries = code.getTries();
            split(tries);
            List<List<Way>> ways = new ArrayList<>(starts.length);
            for (int b = 0; b < starts.length; b++) ways.add(ways(b, tries));
            return build(payloads, ways);
        }

        private void add(InsnData d) {
            d.decode();
            Opcode op = d.getOpcode();
            int target = jumps(op) ? d.getTarget() : -1;
            if (op == Opcode.PACKED_SWITCH_PAYLOAD || op == Opcode.SPARSE_SWITCH_PAYLOAD) {
                var p = (ISwitchPayload) d.getPayload();
                switches.put(
                        d.getOffset(), new Switch(p.getKeys().clone(), p.getTargets().clone()));
            }
            all.add(new Insn(d.getOffset(), op, target));
        }

        private Insn insn(int realIndex) {
            return all.get(real.get(realIndex));
        }

        /** The first instruction of code at {@code offset} or after it: a jump may land on data. */
        private int from(int offset) {
            int lo = 0;
            int hi = real.size();
            while (lo < hi) {
                int mid = (lo + hi) >>> 1;
                if (insn(mid).offset < offset) lo = mid + 1;
                else hi = mid;
            }
            return lo;
        }

        /** The one a jump goes to; there must be one. */
        private int to(int offset) {
            int i = from(offset);
            if (i == real.size()) throw new IllegalStateException("Jump past the end: " + offset);
            return i;
        }

        /** Where the blocks start. */
        private void split(List<ITry> tries) {
            var leaders = new TreeSet<Integer>();
            leaders.add(0);
            for (int i = 0; i < real.size(); i++) {
                Insn insn = insn(i);
                boolean ends = jumps(insn.op) || isExit(insn.op);
                if (isIf(insn.op) || insn.op == Opcode.GOTO) leaders.add(to(insn.target));
                if (isSwitch(insn.op)) {
                    for (int t : cases(insn).targets) leaders.add(to(insn.offset + t));
                }
                if (ends) leaders.add(i + 1);
            }
            for (ITry t : tries) {
                leaders.add(from(t.getStartOffset()));
                leaders.add(from(t.getEndOffset() + 1));
                for (int h : t.getCatch().getHandlers()) leaders.add(to(h));
                int any = t.getCatch().getCatchAllHandler();
                if (any >= 0) leaders.add(to(any));
            }
            leaders.remove(real.size());
            firsts = new int[leaders.size() + 1];
            starts = new int[leaders.size()];
            int b = 0;
            for (int leader : leaders) {
                firsts[b] = leader;
                starts[b++] = insn(leader).offset;
            }
            firsts[b] = real.size();
        }

        private Switch cases(Insn insn) {
            Switch s = switches.get(insn.target);
            if (s == null) throw new IllegalStateException("No switch data at " + insn.target);
            return s;
        }

        /** The block that starts at the instruction a jump to {@code offset} runs. */
        private int block(int offset) {
            return Arrays.binarySearch(starts, insn(to(offset)).offset);
        }

        /** The edges that leave block {@code b}, in order. */
        private List<Way> ways(int b, List<ITry> tries) {
            Insn last = insn(firsts[b + 1] - 1);
            boolean follows = b + 1 < starts.length;
            var out = new ArrayList<Way>();
            if (isIf(last.op)) {
                out.add(new Way(block(last.target), FlowEdge.TAKEN, List.of()));
                if (follows) out.add(new Way(b + 1, FlowEdge.NOT_TAKEN, List.of()));
            } else if (last.op == Opcode.GOTO) {
                out.add(new Way(block(last.target), FlowEdge.NEXT, List.of()));
            } else if (isSwitch(last.op)) {
                Switch s = cases(last);
                var keys = new TreeMap<Integer, TreeSet<Integer>>(); // by block
                for (int k = 0; k < s.targets.length; k++) {
                    keys.computeIfAbsent(block(last.offset + s.targets[k]), x -> new TreeSet<>())
                            .add(s.keys[k]);
                }
                keys.forEach((to, in) ->
                        out.add(
                                new Way(
                                        to,
                                        FlowEdge.CASE,
                                        in.stream().map(String::valueOf).toList())));
                if (follows) out.add(new Way(b + 1, FlowEdge.DEFAULT, List.of()));
            } else if (!isExit(last.op) && follows) {
                out.add(new Way(b + 1, FlowEdge.NEXT, List.of()));
            }
            if (mayThrow(b)) caught(b, tries, out);
            out.sort(
                    Comparator.<Way>comparingInt(w -> KINDS.indexOf(w.kind))
                            .thenComparingInt(w -> w.to));
            return out;
        }

        private boolean mayThrow(int b) {
            for (int i = firsts[b]; i < firsts[b + 1]; i++) {
                if (MethodFlow.mayThrow(insn(i).op)) return true;
            }
            return false;
        }

        /** The handlers of the {@code try} block {@code b} is in: one edge to each. */
        private void caught(int b, List<ITry> tries, List<Way> out) {
            var types = new LinkedHashMap<Integer, List<String>>(); // by block, in catch order
            var any = new TreeSet<Integer>();
            for (ITry t : tries) {
                if (starts[b] < t.getStartOffset() || starts[b] > t.getEndOffset()) continue;
                ICatch c = t.getCatch();
                for (int h = 0; h < c.getHandlers().length; h++) {
                    List<String> in =
                            types.computeIfAbsent(
                                    block(c.getHandlers()[h]), x -> new ArrayList<>());
                    String type = TraceCode.name(c.getTypes()[h]);
                    if (!in.contains(type)) in.add(type);
                }
                if (c.getCatchAllHandler() >= 0) {
                    int to = block(c.getCatchAllHandler());
                    types.computeIfAbsent(to, x -> new ArrayList<>());
                    any.add(to);
                }
            }
            types.forEach((to, in) -> {
                if (any.contains(to)) in.add(FlowEdge.ANY);
                out.add(new Way(to, FlowEdge.EXCEPTION, List.copyOf(in)));
            });
        }

        /** The answer's blocks, in its order and within the limit, and their edges. */
        private MethodFlow build(BitSet payloads, List<List<Way>> ways) {
            int n = starts.length;
            var reached = new BitSet(n);
            var near = new ArrayList<Integer>(n); // breadth first from the entry
            reached.set(0);
            near.add(0);
            for (int k = 0; k < near.size(); k++) {
                for (Way w : ways.get(near.get(k))) {
                    if (reached.get(w.to)) continue;
                    reached.set(w.to);
                    near.add(w.to);
                }
            }
            var entered = new BitSet(n);
            for (List<Way> from : ways) for (Way w : from) entered.set(w.to);
            for (int b = reached.nextClearBit(0); b < n; b = reached.nextClearBit(b + 1)) {
                // Dead code: after all that runs.
                if (entered.get(b) || !isPadding(b, payloads)) near.add(b);
            }
            var kept = new BitSet(n);
            for (int b : near.subList(0, Math.min(near.size(), MAX_BLOCKS))) kept.set(b);

            var order = new ArrayList<Integer>(); // reachable by address, then the rest
            for (int b = 0; b < n; b++) if (kept.get(b) && reached.get(b)) order.add(b);
            for (int b = 0; b < n; b++) if (kept.get(b) && !reached.get(b)) order.add(b);
            int[] number = new int[n];
            Arrays.fill(number, -1);
            for (int i = 0; i < order.size(); i++) number[order.get(i)] = i;

            var back = back(ways);
            var blocks = new ArrayList<Block>(order.size());
            var edges = new ArrayList<FlowEdge>();
            for (int b : order) {
                int[] insns = new int[firsts[b + 1] - firsts[b]];
                for (int i = 0; i < insns.length; i++) insns[i] = real.get(firsts[b] + i);
                blocks.add(new Block(starts[b], insns, isExit(insn(firsts[b + 1] - 1).op)));
                var from = new ArrayList<FlowEdge>();
                for (int k = 0; k < ways.get(b).size(); k++) {
                    Way w = ways.get(b).get(k);
                    if (number[w.to] < 0) continue;
                    from.add(
                            new FlowEdge(
                                    number[b],
                                    number[w.to],
                                    w.kind,
                                    w.labels,
                                    back.get(b).get(k),
                                    null)); // told by the code shown: FlowConditions
                }
                // The numbers of the answer may not follow the addresses: dead code goes last.
                from.sort(
                        Comparator.<FlowEdge>comparingInt(e -> KINDS.indexOf(e.kind()))
                                .thenComparingInt(FlowEdge::to));
                edges.addAll(from);
            }
            int[] offsets = all.stream().mapToInt(Insn::offset).toArray();
            return new MethodFlow(offsets, payloads, blocks, edges, near.size() - order.size());
        }

        /** The {@code nop} that aligns the data after it: the compiler's, and nobody's code. */
        private boolean isPadding(int b, BitSet payloads) {
            for (int i = firsts[b]; i < firsts[b + 1]; i++) {
                if (insn(i).op != Opcode.NOP) return false;
            }
            return payloads.get(real.get(firsts[b + 1] - 1) + 1);
        }

        /**
         * Which edges of each block close a loop: a walk in depth from the entry, then from the
         * dead code not walked yet, finds those to a block it has not left. Without them there are
         * no cycles. No recursion: a method may have thousands of blocks.
         */
        private List<BitSet> back(List<List<Way>> ways) {
            int n = starts.length;
            var out = new ArrayList<BitSet>(n);
            for (int b = 0; b < n; b++) out.add(new BitSet());
            var seen = new BitSet(n);
            var open = new BitSet(n); // on the way from the root
            int[] next = new int[n]; // the edge of each to follow next
            var path = new ArrayDeque<Integer>();
            for (int root = 0; root < n; root++) {
                if (seen.get(root)) continue;
                seen.set(root);
                open.set(root);
                path.push(root);
                while (!path.isEmpty()) {
                    int b = path.peek();
                    if (next[b] == ways.get(b).size()) {
                        open.clear(path.pop());
                        continue;
                    }
                    int k = next[b]++;
                    int to = ways.get(b).get(k).to;
                    if (open.get(to)) {
                        out.get(b).set(k);
                    } else if (!seen.get(to)) {
                        seen.set(to);
                        open.set(to);
                        path.push(to);
                    }
                }
            }
            return out;
        }
    }

    private static boolean isPayload(Opcode op) {
        return switch (op) {
            case PACKED_SWITCH_PAYLOAD, SPARSE_SWITCH_PAYLOAD, FILL_ARRAY_DATA_PAYLOAD -> true;
            default -> false;
        };
    }

    private static boolean isIf(Opcode op) {
        return switch (op) {
            case IF,
                    IF_EQ,
                    IF_EQZ,
                    IF_GE,
                    IF_GEZ,
                    IF_GT,
                    IF_GTZ,
                    IF_LE,
                    IF_LEZ,
                    IF_LT,
                    IF_LTZ,
                    IF_NE,
                    IF_NEZ ->
                    true;
            default -> false;
        };
    }

    private static boolean isSwitch(Opcode op) {
        return op == Opcode.PACKED_SWITCH || op == Opcode.SPARSE_SWITCH;
    }

    private static boolean isExit(Opcode op) {
        return op == Opcode.RETURN || op == Opcode.RETURN_VOID || op == Opcode.THROW;
    }

    private static boolean jumps(Opcode op) {
        return isIf(op) || isSwitch(op) || op == Opcode.GOTO;
    }

    /** The instructions Dalvik marks as able to throw. */
    private static boolean mayThrow(Opcode op) {
        return switch (op) {
            case CONST_STRING,
                    CONST_CLASS,
                    CONST_METHOD_HANDLE,
                    CONST_METHOD_TYPE,
                    MONITOR_ENTER,
                    MONITOR_EXIT,
                    CHECK_CAST,
                    INSTANCE_OF,
                    ARRAY_LENGTH,
                    NEW_INSTANCE,
                    NEW_ARRAY,
                    FILLED_NEW_ARRAY,
                    FILLED_NEW_ARRAY_RANGE,
                    FILL_ARRAY_DATA,
                    THROW,
                    AGET,
                    AGET_BOOLEAN,
                    AGET_BYTE,
                    AGET_BYTE_BOOLEAN,
                    AGET_CHAR,
                    AGET_OBJECT,
                    AGET_SHORT,
                    AGET_WIDE,
                    APUT,
                    APUT_BOOLEAN,
                    APUT_BYTE,
                    APUT_BYTE_BOOLEAN,
                    APUT_CHAR,
                    APUT_OBJECT,
                    APUT_SHORT,
                    APUT_WIDE,
                    IGET,
                    IPUT,
                    SGET,
                    SPUT,
                    DIV_INT,
                    DIV_INT_LIT,
                    DIV_LONG,
                    REM_INT,
                    REM_INT_LIT,
                    REM_LONG,
                    INVOKE_DIRECT,
                    INVOKE_DIRECT_RANGE,
                    INVOKE_INTERFACE,
                    INVOKE_INTERFACE_RANGE,
                    INVOKE_STATIC,
                    INVOKE_STATIC_RANGE,
                    INVOKE_SUPER,
                    INVOKE_SUPER_RANGE,
                    INVOKE_VIRTUAL,
                    INVOKE_VIRTUAL_RANGE,
                    INVOKE_SPECIAL,
                    INVOKE_POLYMORPHIC,
                    INVOKE_POLYMORPHIC_RANGE,
                    INVOKE_CUSTOM,
                    INVOKE_CUSTOM_RANGE ->
                    true;
            default -> false;
        };
    }
}
