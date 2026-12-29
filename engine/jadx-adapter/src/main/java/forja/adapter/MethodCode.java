package forja.adapter;

import jadx.api.plugins.input.data.ICatch;
import jadx.api.plugins.input.data.ICodeReader;
import jadx.api.plugins.input.data.IFieldRef;
import jadx.api.plugins.input.data.IMethodRef;
import jadx.api.plugins.input.data.ITry;
import jadx.api.plugins.input.insns.InsnData;
import jadx.api.plugins.input.insns.Opcode;
import jadx.api.plugins.input.insns.custom.ISwitchPayload;
import jadx.core.codegen.TypeGen;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The bytecode of a method as a trace reads it (ADR-0006): which instruction gives each register
 * its value and which ones read it. It comes from jadx's input API, the instructions as they are in
 * the dex: jadx's own (its SSA form) are gone once a class is decompiled, and are not what runs.
 *
 * <p>A value is known by its <em>definition</em>: the index of the instruction that gives it, or
 * {@link #param} for a parameter. Both questions, who reads a definition and which definitions
 * reach a read, are answered walking the method on demand, and kept.
 *
 * <p>Not thread-safe: a trace runs in one thread.
 */
final class MethodCode {

    private static final Logger log = LoggerFactory.getLogger(MethodCode.class);

    enum Op {
        /** The result is the argument: a move, a cast. */
        MOVE,
        /** The result is calculated from the arguments: arithmetic, conversions. */
        COMPUTE,
        /** Arguments: the array and the index. */
        ARRAY_GET,
        /** Arguments: the value, the array and the index. */
        ARRAY_PUT,
        /** An array made with its elements, the arguments. */
        ARRAY_OF,
        /** Arguments: the object, unless static. */
        FIELD_GET,
        /** Arguments: the value and the object, unless static. */
        FIELD_PUT,
        /** Arguments: the object, unless static, and the method's. */
        INVOKE,
        RETURN,
        THROW,
        CONST,
        /** {@code new Foo}: {@link Insn#type} is its class. */
        NEW,
        /** What a catch receives. */
        CAUGHT,
        /** Reads its arguments, and its result, if any, says something about them (a length). */
        OTHER
    }

    enum Call {
        /** The method named, and no other: static, private, constructors, {@code super}. */
        DIRECT,
        /** The method named or one that overrides it. */
        VIRTUAL,
        /** Decided at run time by a bootstrap method. */
        DYNAMIC
    }

    /** A method or a field as the bytecode names it. */
    record Ref(String owner, String name, List<String> args, String type) {
        /** {@code name(args)ret}, or {@code name:type} for a field. */
        String shortId() {
            return args == null
                    ? name + ":" + type
                    : name + "(" + String.join("", args) + ")" + type;
        }

        String id() {
            return owner + "->" + shortId();
        }
    }

    /** An instruction. {@code offset} is its address, in code units; {@code result} -1 if none. */
    static final class Insn {
        final int offset;
        final Op op;
        final int[] args;
        final @Nullable Ref ref;
        final @Nullable Call call;
        final boolean isStatic;
        final @Nullable String type;
        int result;

        Insn(
                int offset,
                Op op,
                int result,
                int[] args,
                @Nullable Ref ref,
                @Nullable Call call,
                boolean isStatic,
                @Nullable String type) {
            this.offset = offset;
            this.op = op;
            this.result = result;
            this.args = args;
            this.ref = ref;
            this.call = call;
            this.isStatic = isStatic;
            this.type = type;
        }
    }

    /** The types of the parameters in {@code name(args)ret}. */
    static List<String> params(String shortId) {
        List<String> out = new ArrayList<>();
        int end = shortId.indexOf(')');
        for (int i = shortId.indexOf('(') + 1; i < end; ) {
            int from = i;
            while (shortId.charAt(i) == '[') i++;
            i = shortId.charAt(i) == 'L' ? shortId.indexOf(';', i) + 1 : i + 1;
            out.add(shortId.substring(from, i));
        }
        return out;
    }

    /** Instruction {@code insn} reads the value as its argument {@code arg}. */
    record Use(int insn, int arg) {}

    private static final int[] NONE = {};

    final MethodNode mth;
    final List<Insn> insns = new ArrayList<>();

    /** The registers the parameters come in, {@code this} first. */
    final int[] paramRegs;

    /** The types of the parameters, {@code this} first. */
    final List<String> paramTypes = new ArrayList<>();

    /** Its bytecode is broken, so there are no {@link #insns}: jadx reads the rest of the APK. */
    final boolean unreadable;

    private int[][] next; // where each instruction goes on
    private int[][] handlers; // where each one goes if it throws
    private int[][] previous;
    private int[][] throwing; // the ones that may throw into each

    private final Map<Integer, List<Use>> uses = new HashMap<>();
    private final Map<Long, int[]> definitions = new HashMap<>();

    MethodCode(MethodNode mth) {
        this.mth = mth;
        var info = mth.getMethodInfo();
        if (!mth.getAccessFlags().isStatic()) {
            paramTypes.add(Ids.of(info.getDeclClass()));
        }
        for (ArgType t : info.getArgumentsTypes()) {
            paramTypes.add(TypeGen.signature(t));
        }
        paramRegs = new int[paramTypes.size()];
        ICodeReader shared = mth.getCodeReader();
        if (shared == null) {
            unreadable = false;
            return;
        }
        // Other threads may be reading it: even asking it for the registers moves its place.
        ICodeReader reader = shared.copy();
        int reg = reader.getArgsStartReg();
        if (reg < 0) { // a dex's come in the last registers
            reg = reader.getRegistersCount();
            for (String t : paramTypes) reg -= width(t);
        }
        for (int i = 0; i < paramRegs.length; i++) {
            paramRegs[i] = reg;
            reg += width(paramTypes.get(i));
        }
        unreadable = !read(reader);
    }

    private boolean read(ICodeReader reader) {
        try {
            new Reader(reader).read();
            return true;
        } catch (RuntimeException e) {
            log.warn("Cannot read the bytecode of {}", mth, e);
            insns.clear();
            return false;
        }
    }

    /** The definition that stands for parameter {@code i}. */
    static int param(int i) {
        return -1 - i;
    }

    static boolean isParam(int definition) {
        return definition < 0;
    }

    /** The parameter a definition stands for. */
    static int paramOf(int definition) {
        return -1 - definition;
    }

    /** long and double take two registers. */
    private static int width(String type) {
        return type.equals("J") || type.equals("D") ? 2 : 1;
    }

    /** The instructions that read the value {@code definition} gives. */
    List<Use> uses(int definition) {
        return uses.computeIfAbsent(definition, this::findUses);
    }

    private List<Use> findUses(int definition) {
        List<Use> out = new ArrayList<>();
        int reg;
        var todo = new ArrayDeque<Integer>();
        if (isParam(definition)) {
            reg = paramRegs[paramOf(definition)];
            if (!insns.isEmpty()) todo.add(0);
        } else {
            reg = insns.get(definition).result;
            if (reg < 0) return out;
            for (int n : next[definition]) todo.add(n);
        }
        var seen = new BitSet(insns.size());
        while (!todo.isEmpty()) {
            int i = todo.poll();
            if (seen.get(i)) continue;
            seen.set(i);
            Insn insn = insns.get(i);
            for (int a = 0; a < insn.args.length; a++) {
                if (insn.args[a] == reg) out.add(new Use(i, a));
            }
            // If it throws, it has not written its result.
            for (int h : handlers[i]) todo.add(h);
            if (insn.result != reg) for (int n : next[i]) todo.add(n);
        }
        out.sort((x, y) -> x.insn != y.insn ? x.insn - y.insn : x.arg - y.arg);
        return out;
    }

    /** The definitions that may give argument {@code arg} of instruction {@code insn} its value. */
    int[] definitions(int insn, int arg) {
        return definitions.computeIfAbsent(
                (long) insn << 32 | arg, k -> findDefinitions(insn, insns.get(insn).args[arg]));
    }

    private int[] findDefinitions(int insn, int reg) {
        var found = new TreeSet<Integer>();
        var seen = new BitSet(insns.size());
        var todo = new ArrayDeque<Integer>(); // instructions, as they are about to run
        todo.add(insn);
        while (!todo.isEmpty()) {
            int i = todo.poll();
            if (seen.get(i)) continue;
            seen.set(i);
            if (i == 0) {
                for (int p = 0; p < paramRegs.length; p++) {
                    if (paramRegs[p] == reg) found.add(param(p));
                }
            }
            for (int p : previous[i]) {
                if (insns.get(p).result == reg) found.add(p);
                else todo.add(p);
            }
            for (int p : throwing[i]) todo.add(p);
        }
        return found.stream().mapToInt(Integer::intValue).toArray();
    }

    /** The index of the instruction at {@code offset}; -1 if there is none. */
    int at(int offset) {
        int i = from(offset);
        return i >= 0 && insns.get(i).offset == offset ? i : -1;
    }

    /** The first instruction at {@code offset} or after it: a jump may land on a nop. */
    private int from(int offset) {
        int lo = 0;
        int hi = insns.size();
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (insns.get(mid).offset < offset) lo = mid + 1;
            else hi = mid;
        }
        return lo < insns.size() ? lo : -1;
    }

    /** Reads the instructions and how they follow each other. */
    private final class Reader {
        private final ICodeReader code;
        private final List<int[]> targets = new ArrayList<>(); // offsets, by instruction
        private final BitSet falls = new BitSet(); // the ones that go on to the next
        private final Map<Integer, int[]> payloads = new HashMap<>(); // switches', by offset
        private final Map<Integer, Integer> payloadOf = new HashMap<>(); // by instruction

        Reader(ICodeReader code) {
            this.code = code;
        }

        void read() {
            code.visitInstructions(insn -> {
                insn.decode();
                add(insn);
            });
            int n = insns.size();
            next = new int[n][];
            handlers = new int[n][];
            List<List<Integer>> before = lists(n);
            List<List<Integer>> beforeThrow = lists(n);
            for (int i = 0; i < n; i++) {
                next[i] = follow(i);
                for (int t : next[i]) before.get(t).add(i);
            }
            Arrays.fill(handlers, NONE);
            for (ITry t : code.getTries()) addTry(t, beforeThrow);
            previous = arrays(before);
            throwing = arrays(beforeThrow);
        }

        private int[] follow(int i) {
            var out = new TreeSet<Integer>();
            int[] to = targets.get(i);
            Integer payload = payloadOf.get(i);
            if (payload != null && payloads.containsKey(payload)) {
                int base = insns.get(i).offset;
                to = Arrays.stream(payloads.get(payload)).map(t -> t + base).toArray();
            }
            for (int t : to) {
                int at = from(t);
                if (at >= 0) out.add(at);
            }
            if (falls.get(i) && i + 1 < insns.size()) out.add(i + 1);
            return out.stream().mapToInt(Integer::intValue).toArray();
        }

        private void addTry(ITry t, List<List<Integer>> beforeThrow) {
            var to = new TreeSet<Integer>();
            ICatch c = t.getCatch();
            for (int h : c.getHandlers()) to.add(from(h));
            if (c.getCatchAllHandler() >= 0) to.add(from(c.getCatchAllHandler()));
            to.remove(-1);
            int[] all = to.stream().mapToInt(Integer::intValue).toArray();
            for (int i = 0; i < insns.size(); i++) {
                int o = insns.get(i).offset;
                if (o < t.getStartOffset() || o > t.getEndOffset()) continue;
                int[] had = handlers[i];
                int[] now = Arrays.copyOf(had, had.length + all.length);
                System.arraycopy(all, 0, now, had.length, all.length);
                handlers[i] = now;
                for (int h : all) beforeThrow.get(h).add(i);
            }
        }

        private void push(Insn insn, boolean goesOn, int... to) {
            if (goesOn) falls.set(insns.size());
            insns.add(insn);
            targets.add(to);
        }

        private void simple(InsnData d, Op op, int result, int... args) {
            push(new Insn(d.getOffset(), op, result, args, null, null, false, null), true);
        }

        private void add(InsnData d) {
            switch (d.getOpcode()) {
                case MOVE, MOVE_WIDE, MOVE_OBJECT -> simple(d, Op.MOVE, d.getReg(0), d.getReg(1));
                case MOVE_MULTI -> {
                    for (int i = 0; i + 1 < d.getRegsCount(); i += 2) {
                        simple(d, Op.MOVE, d.getReg(i), d.getReg(i + 1));
                    }
                }
                case CHECK_CAST, CAST ->
                        simple(d, Op.MOVE, d.getReg(0), d.getReg(d.getRegsCount() == 2 ? 1 : 0));
                case MOVE_RESULT -> {
                    // The call before it gives the value: it is its result.
                    if (!insns.isEmpty() && insns.getLast().result < 0) {
                        insns.getLast().result = d.getReg(0);
                    }
                    simple(d, Op.OTHER, -1);
                }
                case MOVE_EXCEPTION -> simple(d, Op.CAUGHT, d.getReg(0));
                case CONST,
                        CONST_WIDE,
                        CONST_STRING,
                        CONST_CLASS,
                        CONST_METHOD_HANDLE,
                        CONST_METHOD_TYPE ->
                        simple(d, Op.CONST, d.getReg(0));
                case NEW_INSTANCE ->
                        push(
                                new Insn(
                                        d.getOffset(),
                                        Op.NEW,
                                        d.getReg(0),
                                        NONE,
                                        null,
                                        null,
                                        false,
                                        d.getIndexAsType()),
                                true);
                case NEW_ARRAY -> simple(d, Op.OTHER, d.getReg(0), d.getReg(1));
                case FILLED_NEW_ARRAY, FILLED_NEW_ARRAY_RANGE -> {
                    int[] args = new int[d.getRegsCount()];
                    boolean range = d.getOpcode().name().endsWith("RANGE");
                    for (int i = 0; i < args.length; i++) {
                        args[i] = range ? d.getReg(0) + i : d.getReg(i);
                    }
                    simple(d, Op.ARRAY_OF, d.getResultReg(), args);
                }
                case AGET,
                        AGET_BOOLEAN,
                        AGET_BYTE,
                        AGET_BYTE_BOOLEAN,
                        AGET_CHAR,
                        AGET_OBJECT,
                        AGET_SHORT,
                        AGET_WIDE ->
                        simple(d, Op.ARRAY_GET, d.getReg(0), d.getReg(1), d.getReg(2));
                case APUT,
                        APUT_BOOLEAN,
                        APUT_BYTE,
                        APUT_BYTE_BOOLEAN,
                        APUT_CHAR,
                        APUT_OBJECT,
                        APUT_SHORT,
                        APUT_WIDE ->
                        simple(d, Op.ARRAY_PUT, -1, d.getReg(0), d.getReg(1), d.getReg(2));
                case IGET -> field(d, Op.FIELD_GET, d.getReg(0), false, d.getReg(1));
                case SGET -> field(d, Op.FIELD_GET, d.getReg(0), true);
                case IPUT -> field(d, Op.FIELD_PUT, -1, false, d.getReg(0), d.getReg(1));
                case SPUT -> field(d, Op.FIELD_PUT, -1, true, d.getReg(0));
                case INVOKE_STATIC -> invoke(d, Call.DIRECT, true, false);
                case INVOKE_STATIC_RANGE -> invoke(d, Call.DIRECT, true, true);
                case INVOKE_DIRECT, INVOKE_SUPER, INVOKE_SPECIAL ->
                        invoke(d, Call.DIRECT, false, false);
                case INVOKE_DIRECT_RANGE, INVOKE_SUPER_RANGE -> invoke(d, Call.DIRECT, false, true);
                case INVOKE_VIRTUAL, INVOKE_INTERFACE, INVOKE_POLYMORPHIC ->
                        invoke(d, Call.VIRTUAL, false, false);
                case INVOKE_VIRTUAL_RANGE, INVOKE_INTERFACE_RANGE, INVOKE_POLYMORPHIC_RANGE ->
                        invoke(d, Call.VIRTUAL, false, true);
                case INVOKE_CUSTOM, INVOKE_CUSTOM_RANGE -> {
                    int[] args = new int[d.getRegsCount()];
                    boolean range = d.getOpcode() == Opcode.INVOKE_CUSTOM_RANGE;
                    for (int i = 0; i < args.length; i++) {
                        args[i] = range ? d.getReg(0) + i : d.getReg(i);
                    }
                    push(
                            new Insn(
                                    d.getOffset(),
                                    Op.INVOKE,
                                    d.getResultReg(),
                                    args,
                                    null,
                                    Call.DYNAMIC,
                                    true,
                                    null),
                            true);
                }
                case RETURN ->
                        push(
                                new Insn(
                                        d.getOffset(),
                                        Op.RETURN,
                                        -1,
                                        new int[] {d.getReg(0)},
                                        null,
                                        null,
                                        false,
                                        null),
                                false);
                case RETURN_VOID ->
                        push(
                                new Insn(
                                        d.getOffset(), Op.OTHER, -1, NONE, null, null, false, null),
                                false);
                case THROW ->
                        push(
                                new Insn(
                                        d.getOffset(),
                                        Op.THROW,
                                        -1,
                                        new int[] {d.getReg(0)},
                                        null,
                                        null,
                                        false,
                                        null),
                                false);
                case GOTO ->
                        push(
                                new Insn(
                                        d.getOffset(), Op.OTHER, -1, NONE, null, null, false, null),
                                false,
                                d.getTarget());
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
                        push(
                                new Insn(
                                        d.getOffset(),
                                        Op.OTHER,
                                        -1,
                                        regs(d, 0),
                                        null,
                                        null,
                                        false,
                                        null),
                                true,
                                d.getTarget());
                case PACKED_SWITCH, SPARSE_SWITCH -> {
                    if (d.getPayload() instanceof ISwitchPayload p) { // a class file's
                        int[] to = Arrays.copyOf(p.getTargets(), p.getTargets().length + 1);
                        to[to.length - 1] = d.getTarget();
                        push(
                                new Insn(
                                        d.getOffset(),
                                        Op.OTHER,
                                        -1,
                                        regs(d, 0),
                                        null,
                                        null,
                                        false,
                                        null),
                                false,
                                to);
                    } else {
                        payloadOf.put(insns.size(), d.getTarget());
                        simple(d, Op.OTHER, -1, regs(d, 0));
                    }
                }
                case PACKED_SWITCH_PAYLOAD, SPARSE_SWITCH_PAYLOAD -> {
                    if (d.getPayload() instanceof ISwitchPayload p) {
                        payloads.put(d.getOffset(), p.getTargets());
                    }
                }
                case FILL_ARRAY_DATA_PAYLOAD, NOP, UNKNOWN -> {}
                case CMPG_DOUBLE,
                        CMPG_FLOAT,
                        CMPL_DOUBLE,
                        CMPL_FLOAT,
                        CMP_LONG,
                        INSTANCE_OF,
                        ARRAY_LENGTH ->
                        simple(d, Op.OTHER, d.getReg(0), regs(d, 1));
                case MONITOR_ENTER, MONITOR_EXIT, FILL_ARRAY_DATA ->
                        simple(d, Op.OTHER, -1, regs(d, 0));
                default -> {
                    // Arithmetic and conversions: the result, then what it is made from.
                    if (d.getRegsCount() == 0) simple(d, Op.OTHER, -1);
                    else if (d.getRegsCount() == 1) simple(d, Op.COMPUTE, d.getReg(0), d.getReg(0));
                    else simple(d, Op.COMPUTE, d.getReg(0), regs(d, twoAddress(d) ? 0 : 1));
                }
            }
        }

        /** {@code add-int/2addr a, b}, and the rest of its kind: the first is an operand too. */
        private static boolean twoAddress(InsnData d) {
            int opcode = d.getRawOpcodeUnit() & 0xff;
            return d.getRegsCount() == 2 && opcode >= 0xb0 && opcode <= 0xcf;
        }

        private void field(InsnData d, Op op, int result, boolean isStatic, int... args) {
            IFieldRef f = d.getIndexAsField();
            var ref = new Ref(f.getParentClassType(), f.getName(), null, f.getType());
            push(new Insn(d.getOffset(), op, result, args, ref, null, isStatic, null), true);
        }

        private void invoke(InsnData d, Call call, boolean isStatic, boolean range) {
            IMethodRef m = d.getIndexAsMethod();
            m.load();
            var ref =
                    new Ref(
                            m.getParentClassType(),
                            m.getName(),
                            List.copyOf(m.getArgTypes()),
                            m.getReturnType());
            int[] args = new int[ref.args().size() + (isStatic ? 0 : 1)];
            int k = 0;
            for (int a = 0; a < args.length; a++) {
                args[a] = range ? d.getReg(0) + k : d.getReg(k);
                boolean self = !isStatic && a == 0;
                k += self ? 1 : width(ref.args().get(isStatic ? a : a - 1));
            }
            push(
                    new Insn(
                            d.getOffset(),
                            Op.INVOKE,
                            d.getResultReg(),
                            args,
                            ref,
                            call,
                            isStatic,
                            null),
                    true);
        }

        private int[] regs(InsnData d, int from) {
            int[] out = new int[d.getRegsCount() - from];
            for (int i = 0; i < out.length; i++) out[i] = d.getReg(from + i);
            return out;
        }

        private static List<List<Integer>> lists(int n) {
            List<List<Integer>> out = new ArrayList<>(n);
            for (int i = 0; i < n; i++) out.add(new ArrayList<>(2));
            return out;
        }

        private static int[][] arrays(List<List<Integer>> lists) {
            return lists.stream()
                    .map(l -> l.stream().mapToInt(Integer::intValue).toArray())
                    .toArray(int[][]::new);
        }
    }
}
