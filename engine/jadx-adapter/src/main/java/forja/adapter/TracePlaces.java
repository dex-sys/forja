package forja.adapter;

import forja.adapter.MethodCode.Insn;
import forja.adapter.MethodCode.Op;
import forja.protocol.TracePoint;
import jadx.api.ICodeInfo;
import jadx.api.metadata.ICodeAnnotation;
import jadx.api.metadata.ICodeNodeRef;
import jadx.api.metadata.annotations.InsnCodeOffset;
import jadx.api.metadata.annotations.NodeDeclareRef;
import jadx.api.metadata.annotations.NodeEnd;
import jadx.api.metadata.annotations.VarNode;
import jadx.api.metadata.annotations.VarRef;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.function.UnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jetbrains.annotations.Nullable;

/**
 * From the Java jadx writes to the bytecode, and back (ADR-0006). jadx marks each statement with
 * the address of the instruction it ends with, so what is inside one ({@code a(b(x))}) is found by
 * the name it calls.
 */
final class TracePlaces {

    /** A statement: where it starts, and the address of its last instruction. */
    private record Statement(int start, int offset) {}

    /** What the code of a class holds of one method. */
    private static final class Body {
        final int declaration;

        /** Where its parameters end: `int i;` may come before any statement. */
        final int signatureEnd;

        int end = Integer.MAX_VALUE;
        final Map<Integer, VarNode> variables = new TreeMap<>(); // by the place of declaration
        final List<Statement> statements = new ArrayList<>();

        /** The places that name a symbol or a variable, by offset. */
        final TreeMap<Integer, ICodeAnnotation> names = new TreeMap<>();

        Body(int declaration, int signatureEnd) {
            this.declaration = declaration;
            this.signatureEnd = signatureEnd;
        }

        /** The statement {@code pos} is in; -1 for the signature. */
        int statementAt(int pos) {
            int found = -1;
            for (int i = 0; i < statements.size() && statements.get(i).start <= pos; i++) found = i;
            return found;
        }

        /** The address of the statement that ends last before this one does; -1 if none. */
        int before(int statement) {
            int out = -1;
            int offset = statements.get(statement).offset;
            for (Statement s : statements) if (s.offset < offset) out = Math.max(out, s.offset);
            return out;
        }

        int after(int statement) {
            int out = Integer.MAX_VALUE;
            int offset = statements.get(statement).offset;
            for (Statement s : statements) if (s.offset > offset) out = Math.min(out, s.offset);
            return out;
        }

        int end(int statement) {
            return statement + 1 < statements.size() ? statements.get(statement + 1).start : end;
        }
    }

    private final String code;
    private final Map<MethodNode, Body> bodies = new HashMap<>();
    private final TreeMap<Integer, MethodNode> owners = new TreeMap<>(); // method by place

    TracePlaces(ICodeInfo info, UnaryOperator<MethodNode> real) {
        code = info.getCodeStr();
        var open = new ArrayDeque<ICodeNodeRef>();
        for (var e : new TreeMap<>(info.getCodeMetadata().getAsMap()).entrySet()) {
            int pos = e.getKey();
            MethodNode in = open.peek() instanceof MethodNode m ? m : null;
            Body body = in == null ? null : bodies.get(in);
            switch (e.getValue()) {
                case NodeDeclareRef d when d.getNode() instanceof MethodNode m -> {
                    bodies.put(m, new Body(pos, signatureEnd(pos)));
                    open.push(m);
                    owners.put(pos, m);
                }
                case NodeDeclareRef d when d.getNode() instanceof ClassNode c -> open.push(c);
                case NodeDeclareRef d when d.getNode() instanceof VarNode v && body != null ->
                        body.variables.put(pos, v);
                case NodeEnd end -> {
                    if (body != null) body.end = pos;
                    if (!open.isEmpty()) open.pop();
                    if (open.peek() instanceof MethodNode m) owners.put(pos, m);
                }
                case InsnCodeOffset o when body != null ->
                        body.statements.add(new Statement(pos, o.getOffset()));
                case ICodeAnnotation a when body != null -> body.names.put(pos, a);
                default -> {}
            }
        }
        // jadx may write what a bridge calls in the bridge's place.
        for (MethodNode m : List.copyOf(bodies.keySet())) {
            MethodNode r = real.apply(m);
            if (r != m && !bodies.containsKey(r)) {
                bodies.put(r, bodies.remove(m));
                owners.replaceAll((pos, o) -> o == m ? r : o);
            }
        }
    }

    /** The definitions of a variable, and the method they are in. */
    record Value(MethodNode mth, Set<Integer> definitions) {}

    // --- From the code ---------------------------------------------------------------------------

    /** The variable declared at {@code declaration}; null if it cannot be told in the bytecode. */
    @Nullable
    Value variable(int declaration, Function<MethodNode, MethodCode> codes) {
        for (var e : bodies.entrySet()) {
            VarNode v = e.getValue().variables.get(declaration);
            if (v == null) continue;
            var found = definitions(e.getValue(), declaration, v, codes.apply(e.getKey()));
            return found.isEmpty() ? null : new Value(e.getKey(), found);
        }
        return null;
    }

    private Set<Integer> definitions(Body body, int declaration, VarNode v, MethodCode in) {
        var out = new TreeSet<Integer>();
        if (declaration < body.signatureEnd) { // a parameter
            for (int p = 0; p < in.paramRegs.length; p++) {
                if (in.paramRegs[p] == v.getReg()) out.add(MethodCode.param(p));
            }
            return out;
        }
        var places = new ArrayList<Integer>();
        places.add(declaration);
        for (var n : body.names.entrySet()) {
            if (n.getValue() instanceof VarRef r && r.getRefPos() == declaration) {
                places.add(n.getKey());
            }
        }
        boolean lost = false;
        for (int pos : places) {
            Assignment how = assignment(pos);
            int s = body.statementAt(pos);
            if (how == Assignment.NONE || s < 0) continue;
            int at = in.at(body.statements.get(s).offset);
            int result = at < 0 ? -1 : in.insns.get(at).result;
            // `y = f(x++)` ends with what y gets.
            if (how == Assignment.PLAIN ? result >= 0 : result == v.getReg()) {
                out.add(at);
                continue;
            }
            // The value may be given by several instructions of the statement: a conditional.
            Set<Integer> within = given(body, s, v, in);
            out.addAll(within);
            lost |=
                    how == Assignment.UPDATE
                            && within.stream().noneMatch(i -> in.insns.get(i).op == Op.COMPUTE);
        }
        if (out.isEmpty()) out.addAll(read(body, places, v.getReg(), in));
        if (lost) out.addAll(updates(out, v.getReg(), in));
        return out;
    }

    /**
     * The instructions of a statement that give variable {@code v} its value. Its register may hold
     * other things on the way: in {@code (i & 1) == 0 || (x = this.f) == null}, first {@code i &
     * 1}.
     */
    private static Set<Integer> given(Body body, int statement, VarNode v, MethodCode in) {
        var out = new TreeSet<Integer>();
        int before = body.before(statement);
        int after = body.after(statement);
        for (int i = 0; i < in.insns.size(); i++) {
            Insn insn = in.insns.get(i);
            if (insn.offset <= before || insn.offset >= after) continue;
            if (insn.result == v.getReg() && mayGive(insn, v.getType())) out.add(i);
        }
        var read = new TreeSet<Integer>(); // by the statements that follow
        for (int d : out) {
            for (MethodCode.Use use : in.uses(d)) {
                int at = in.insns.get(use.insn()).offset;
                if (at <= before || at >= after) read.add(d);
            }
        }
        return read.isEmpty() ? out : read;
    }

    /** Whether the result of {@code insn} may be of {@code type}, as far as it says. */
    private static boolean mayGive(Insn insn, ArgType type) {
        String result =
                switch (insn.op) {
                    case COMPUTE -> "I";
                    case INVOKE, FIELD_GET -> insn.ref == null ? null : insn.ref.type();
                    case NEW, ARRAY_OF, CAUGHT -> "Ljava/lang/Object;";
                    default -> null;
                };
        if (result == null || !type.isTypeKnown()) return true;
        return type.isPrimitive() == (result.length() == 1);
    }

    /**
     * The calculations that leave in {@code reg} what they make of its value, from those {@code
     * known}: the {@code i++} of a {@code for} runs far from where it is written.
     */
    private static Set<Integer> updates(Set<Integer> known, int reg, MethodCode in) {
        var out = new TreeSet<>(known);
        for (boolean more = true; more; ) {
            more = false;
            for (int i = 0; i < in.insns.size(); i++) {
                Insn insn = in.insns.get(i);
                if (insn.op != Op.COMPUTE || insn.result != reg || out.contains(i)) continue;
                for (int a = 0; a < insn.args.length; a++) {
                    if (insn.args[a] != reg) continue;
                    if (Arrays.stream(in.definitions(i, a)).anyMatch(out::contains)) {
                        more |= out.add(i);
                    }
                }
            }
        }
        return out;
    }

    /** The definitions the statements that read the variable get it from. */
    private Set<Integer> read(Body body, List<Integer> places, int reg, MethodCode in) {
        var out = new TreeSet<Integer>();
        for (int pos : places) {
            int s = body.statementAt(pos);
            int at = s < 0 ? -1 : in.at(body.statements.get(s).offset);
            if (at < 0) continue;
            Insn insn = in.insns.get(at);
            for (int a = 0; a < insn.args.length; a++) {
                if (insn.args[a] == reg) for (int d : in.definitions(at, a)) out.add(d);
            }
        }
        return out;
    }

    /** What a statement does to a variable it names. */
    private enum Assignment {
        NONE,
        /** {@code x = …} */
        PLAIN,
        /** {@code x += …}, {@code x++} */
        UPDATE
    }

    private static final Pattern UPDATE = Pattern.compile(" ?(\\+\\+|--|([-+*/%&|^]|<<|>>>?)=)");
    private static final Pattern PLAIN = Pattern.compile(" ?=[^=]");

    private Assignment assignment(int pos) {
        int end = Annotations.identEnd(code, pos);
        Matcher after = PLAIN.matcher(code).region(end, code.length());
        if (after.lookingAt()) return Assignment.PLAIN;
        if (after.usePattern(UPDATE).lookingAt()) return Assignment.UPDATE;
        boolean before =
                pos >= 2 && (code.startsWith("++", pos - 2) || code.startsWith("--", pos - 2));
        return before ? Assignment.UPDATE : Assignment.NONE;
    }

    /**
     * What the call named at {@code pos} returns. By the name in the code: jadx does not mark the
     * functions outside the APK, and those are where many values come from ({@code getDeviceId()}).
     * Null if the name is in the statement more or fewer times than the bytecode calls it: any
     * choice could be another value.
     */
    @Nullable
    Value call(int pos, Function<MethodNode, MethodCode> codes) {
        var owner = owners.floorEntry(pos);
        int end = pos < code.length() ? Annotations.identEnd(code, pos) : pos;
        if (owner == null || end == pos || code.charAt(Math.min(end, code.length() - 1)) != '(') {
            return null;
        }
        MethodNode mth = owner.getValue();
        Body body = bodies.get(mth);
        int s = body.statementAt(pos);
        if (s < 0) return null;
        // An alias in the code is another name in the bytecode.
        String name =
                body.names.get(pos) instanceof MethodNode callee
                        ? callee.getName()
                        : code.substring(pos, end);
        MethodCode in = codes.apply(mth);
        List<Integer> written = written(code.substring(pos, end), body, s);
        int which = written.indexOf(pos);
        if (which < 0) return null;
        List<Integer> calls = calls(in, name, body.before(s), body.statements.get(s).offset);
        // The mark of `a() && b()` is the first condition's: the rest come after it.
        if (calls.size() != written.size()) {
            calls = calls(in, name, body.before(s), body.after(s) - 1);
        }
        return calls.size() == written.size() ? new Value(mth, Set.of(calls.get(which))) : null;
    }

    /** The calls to a function of that name after one address and up to another. */
    private static List<Integer> calls(MethodCode in, String name, int after, int upTo) {
        var out = new ArrayList<Integer>();
        for (int i = 0; i < in.insns.size(); i++) {
            Insn insn = in.insns.get(i);
            if (insn.offset <= after || insn.offset > upTo) continue;
            if (insn.op == Op.INVOKE && insn.ref != null && insn.ref.name().equals(name)) {
                out.add(i);
            }
        }
        return out;
    }

    /**
     * The places a statement calls {@code name}, as they run: a call runs when its arguments are
     * done, so {@code b} goes first in {@code f(f(b))}, and {@code a} in {@code f(a).f(b)}.
     */
    private List<Integer> written(String name, Body body, int statement) {
        var byEnd = new TreeMap<Integer, Integer>();
        int to = Math.min(body.end(statement), code.length());
        int from = body.statements.get(statement).start;
        for (int i = from; i < to; i++) {
            char c = code.charAt(i);
            if (c == '"' || c == '\'') {
                i = Usages.literalEnd(code, i);
            } else if (Character.isJavaIdentifierStart(code.codePointAt(i))) {
                int end = Annotations.identEnd(code, i);
                if (code.startsWith("(", end) && code.substring(i, end).equals(name)) {
                    byEnd.put(closing(end, to), i);
                }
                i = Math.max(i, end - 1);
            }
        }
        return List.copyOf(byEnd.values());
    }

    /** A static initializer has no parameters. */
    private int signatureEnd(int declaration) {
        int open = Annotations.identEnd(code, declaration);
        return code.startsWith("(", open) ? closing(open, code.length()) : declaration;
    }

    /** Where the parenthesis open at {@code open} closes. */
    private int closing(int open, int to) {
        int depth = 0;
        for (int i = open; i < to; i++) {
            char c = code.charAt(i);
            if (c == '"' || c == '\'') i = Usages.literalEnd(code, i);
            else if (c == '(') depth++;
            else if (c == ')' && --depth == 0) return i;
        }
        return to + open; // it does not: after the others, each in its place
    }

    // --- To the code -----------------------------------------------------------------------------

    /**
     * Where the code shows a place of the bytecode: the parameter, or the name called or the field
     * used by the instruction, or else its statement. -1 if the code does not have the method.
     */
    int find(DataTrace.Place place, MethodCode in) {
        Body body = bodies.get(place.mth());
        if (body == null) return -1;
        if (place.offset() == TracePoint.DECLARATION) return body.declaration;
        if (place.offset() < 0) {
            int reg = in.paramRegs[MethodCode.paramOf(place.offset())];
            for (var v : body.variables.entrySet()) {
                if (v.getValue().getReg() == reg && v.getKey() < body.signatureEnd) {
                    return v.getKey();
                }
            }
            return body.declaration;
        }
        int at = in.at(place.offset());
        Insn insn = at < 0 ? null : in.insns.get(at);
        int best = -1;
        int statement = -1;
        for (int s = 0; s < body.statements.size(); s++) {
            Statement st = body.statements.get(s);
            if (st.offset < place.offset()) continue;
            if (statement < 0 || st.offset < body.statements.get(statement).offset) statement = s;
            if (insn == null || insn.ref == null) continue;
            int name = named(body, s, insn);
            if (name >= 0 && (best < 0 || st.offset < body.statements.get(best).offset)) best = s;
        }
        if (best >= 0) return named(body, best, insn);
        if (statement >= 0) return text(body.statements.get(statement).start);
        return body.declaration;
    }

    /** A statement may be marked before its indentation. */
    private int text(int pos) {
        int i = pos;
        while (i < code.length() && Character.isWhitespace(code.charAt(i))) i++;
        return i < code.length() ? i : pos;
    }

    private static int named(Body body, int statement, Insn insn) {
        String name = insn.ref.shortId();
        for (var n :
                body.names
                        .subMap(body.statements.get(statement).start, body.end(statement))
                        .entrySet()) {
            boolean same =
                    switch (n.getValue()) {
                        case MethodNode m -> m.getMethodInfo().getShortId().equals(name);
                        case FieldNode f -> f.getFieldInfo().getShortId().equals(name);
                        default -> false;
                    };
            if (same) return n.getKey();
        }
        return -1;
    }
}
