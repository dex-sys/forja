package forja.adapter;

import forja.protocol.FlowLine;
import forja.protocol.TracePlaceResult;
import jadx.api.ICodeInfo;
import jadx.api.metadata.ICodeAnnotation;
import jadx.api.metadata.ICodeNodeRef;
import jadx.api.metadata.annotations.InsnCodeOffset;
import jadx.api.metadata.annotations.NodeDeclareRef;
import jadx.api.metadata.annotations.NodeEnd;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.UnaryOperator;
import org.jetbrains.annotations.Nullable;

/** Where the code of a class shows the instructions of a method: in its smali and in its Java. */
final class FlowText {

    private FlowText() {}

    // --- Smali -----------------------------------------------------------------------------------

    /**
     * The line of one instruction, after the labels that name it. An instruction baksmali cannot
     * write it replaces with a {@code nop}, after comments that say what it was: they are kept.
     *
     * @param payload it stands for data ({@code .packed-switch} and the like), with no lines
     */
    record SmaliInsn(boolean payload, List<FlowLine> lines) {}

    /**
     * The instructions of a method as its class's smali lists them, in order; null if it is not
     * there. {@code smali} is the top-level class's, with its inner ones.
     */
    static @Nullable List<SmaliInsn> smali(String smali, String classId, String shortId) {
        boolean inClass = false;
        String classEnd = " " + written(classId);
        String methodEnd = " " + written(shortId);
        for (int at = 0; at < smali.length(); ) {
            int nl = smali.indexOf('\n', at);
            int end = nl < 0 ? smali.length() : nl;
            String text = smali.substring(at, end).strip();
            at = end + 1;
            if (text.startsWith(".class ")) {
                inClass = text.endsWith(classEnd);
            } else if (inClass && text.startsWith(".method ") && text.endsWith(methodEnd)) {
                return body(smali, at);
            }
        }
        return null;
    }

    /**
     * The instructions of the method whose {@code .method} line ends just before {@code from}, up
     * to its {@code .end method}; null if it has none.
     */
    static @Nullable List<SmaliInsn> body(String smali, int from) {
        var out = new ArrayList<SmaliInsn>();
        var labels = new ArrayList<FlowLine>();
        String skip = null; // the end of the block being skipped
        boolean invalid = false; // in the comments on an instruction that cannot be written
        for (int at = from; at < smali.length(); ) {
            int nl = smali.indexOf('\n', at);
            int end = nl < 0 ? smali.length() : nl;
            String text = smali.substring(at, end).strip();
            int start = text.isEmpty() ? at : smali.indexOf(text.charAt(0), at);
            at = end + 1;
            if (skip != null) {
                if (text.startsWith(skip)) skip = null;
            } else if (text.equals(".end method")) {
                return out;
            } else if (text.startsWith(".annotation ")) {
                skip = ".end annotation";
            } else if (text.startsWith(".packed-switch ")
                    || text.startsWith(".sparse-switch")
                    || text.startsWith(".array-data ")) {
                skip = ".end " + text.substring(1).split(" ", 2)[0];
                out.add(new SmaliInsn(true, List.of()));
                labels.clear(); // the data's
            } else if (text.startsWith("#Invalid") || invalid && text.startsWith("#")) {
                invalid = true;
                labels.add(new FlowLine(TracePlaceResult.SMALI, start, text));
            } else if (text.startsWith(":")) {
                labels.add(new FlowLine(TracePlaceResult.SMALI, start, text));
            } else if (!text.isEmpty() && !text.startsWith(".") && !text.startsWith("#")) {
                labels.add(new FlowLine(TracePlaceResult.SMALI, start, text));
                out.add(new SmaliInsn(false, List.copyOf(labels)));
                labels.clear();
                invalid = false;
            }
        }
        return null;
    }

    /**
     * The id of a class, or a method's short one, as baksmali writes it: each name with a space of
     * any kind (dex 040 allows them) in backticks.
     */
    static String written(String id) {
        if (id.chars().noneMatch(FlowText::isSpace)) return id;
        var out = new StringBuilder();
        int at = Math.max(0, id.indexOf('(')); // a class has none
        name(id.substring(0, at), out);
        while (at < id.length()) {
            char c = id.charAt(at++);
            out.append(c);
            if (c != 'L') continue;
            for (int end = at; end < id.length(); end++) { // the parts of a class's name
                char d = id.charAt(end);
                if (d != '/' && d != ';') continue;
                name(id.substring(at, end), out);
                out.append(d);
                at = end + 1;
                if (d == ';') break;
            }
        }
        return out.toString();
    }

    private static void name(String name, StringBuilder out) {
        String tick = name.chars().anyMatch(FlowText::isSpace) ? "`" : "";
        out.append(tick).append(name).append(tick);
    }

    private static boolean isSpace(int c) {
        return Character.getType(c) == Character.SPACE_SEPARATOR;
    }

    // --- Java ------------------------------------------------------------------------------------

    /**
     * The lines of the Java that jadx marks with an instruction of {@code mth}, by its address;
     * none if it does not write the method.
     *
     * @param real the method a bridge calls, or the same one (see {@link TraceCode.Bridges})
     */
    static Map<Integer, List<FlowLine>> java(
            ICodeInfo info, MethodNode mth, UnaryOperator<MethodNode> real) {
        String code = info.getCodeStr();
        var out = new HashMap<Integer, List<FlowLine>>();
        statements(code, Marks.of(info), mth, real)
                .forEach((pos, offset) -> {
                    FlowLine line = line(code, pos);
                    if (line != null) out.computeIfAbsent(offset, x -> new ArrayList<>()).add(line);
                });
        return out;
    }

    /** What jadx marks in the Java of a class, by place, and where each method is declared. */
    record Marks(TreeMap<Integer, ICodeAnnotation> all, Map<MethodNode, Integer> declared) {

        /** Sorts them all: once for all the methods of a class. */
        static Marks of(ICodeInfo info) {
            var all = new TreeMap<>(info.getCodeMetadata().getAsMap());
            var declared = new HashMap<MethodNode, Integer>();
            for (var e : all.entrySet()) {
                if (e.getValue() instanceof NodeDeclareRef d
                        && d.getNode() instanceof MethodNode m) {
                    declared.put(m, e.getKey());
                }
            }
            return new Marks(all, declared);
        }
    }

    /**
     * The places of the Java that jadx marks with an instruction of {@code mth}: the address of
     * each, by place; none if it does not write the method.
     */
    static TreeMap<Integer, Integer> statements(
            String code, Marks marks, MethodNode mth, UnaryOperator<MethodNode> real) {
        Integer declaration = declaration(marks.declared, mth, real);
        var offsets = new TreeMap<Integer, Integer>(); // by place
        if (declaration == null) return offsets;
        int depth = 0; // of what is declared inside: 1 is the method itself
        int end = code.length();
        for (var e : marks.all.tailMap(declaration).entrySet()) {
            switch (e.getValue()) {
                case NodeDeclareRef d when hasEnd(d.getNode()) -> depth++;
                case NodeEnd x -> depth--;
                case InsnCodeOffset o -> {
                    if (depth == 1) offsets.put(e.getKey(), o.getOffset());
                }
                default -> {}
            }
            if (depth == 0) {
                end = e.getKey();
                break;
            }
        }
        // jadx writes a lambda's body where it is made, with no mark of its own: the addresses in
        // it are of the lambda's method, not of this one.
        for (int[] body : lambdas(code, declaration, end)) {
            offsets.subMap(body[0], body[1]).clear();
        }
        return offsets;
    }

    /** jadx may write what a bridge calls in the bridge's place. */
    private static @Nullable Integer declaration(
            Map<MethodNode, Integer> declared, MethodNode mth, UnaryOperator<MethodNode> real) {
        MethodNode target = real.apply(mth);
        // A bridge's own declaration may hold the other method's code.
        if (target != mth && !declared.containsKey(target)) return null;
        Integer own = declared.get(mth);
        if (own != null) return own;
        for (var e : declared.entrySet()) {
            if (real.apply(e.getKey()) == mth) return e.getValue();
        }
        return null;
    }

    /** jadx closes what has a body: classes and methods, not abstract or native ones. */
    static boolean hasEnd(ICodeNodeRef node) {
        return node instanceof ClassNode
                || node instanceof MethodNode m
                        && !m.getAccessFlags().isAbstract()
                        && !m.getAccessFlags().isNative();
    }

    /** The braces of the lambdas written between two places, as {open, close}. */
    private static List<int[]> lambdas(String code, int from, int to) {
        var out = new ArrayList<int[]>();
        for (int i = from; i < to; i++) {
            int skipped = skip(code, i);
            if (skipped != i) {
                i = skipped;
            } else if (code.startsWith("->", i)) {
                int open = i + 2;
                while (open < to && Character.isWhitespace(code.charAt(open))) open++;
                if (open < to && code.charAt(open) == '{') {
                    i = closing(code, open, to);
                    out.add(new int[] {open, i});
                }
            }
        }
        return out;
    }

    private static int closing(String code, int open, int to) {
        int depth = 0;
        for (int i = open; i < to; i++) {
            int skipped = skip(code, i);
            if (skipped != i) i = skipped;
            else if (code.charAt(i) == '{') depth++;
            else if (code.charAt(i) == '}' && --depth == 0) return i;
        }
        return to;
    }

    /** The end of the literal or comment that starts at {@code i}; {@code i} if none does. */
    private static int skip(String code, int i) {
        char c = code.charAt(i);
        if (c == '"' || c == '\'') return Usages.literalEnd(code, i);
        if (code.startsWith("//", i)) {
            int end = code.indexOf('\n', i);
            return end < 0 ? code.length() : end;
        }
        if (code.startsWith("/*", i)) {
            int end = code.indexOf("*/", i + 2);
            return end < 0 ? code.length() : end + 1;
        }
        return i;
    }

    /** The line {@code pos} is in, without its indentation; null if it is blank. */
    private static @Nullable FlowLine line(String code, int pos) {
        int from = code.lastIndexOf('\n', pos - 1) + 1;
        int nl = code.indexOf('\n', from);
        String text = code.substring(from, nl < 0 ? code.length() : nl).strip();
        if (text.isEmpty()) return null;
        return new FlowLine(TracePlaceResult.JAVA, code.indexOf(text.charAt(0), from), text);
    }
}
