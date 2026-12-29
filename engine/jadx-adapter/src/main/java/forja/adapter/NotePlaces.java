package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.FlowLine;
import forja.protocol.NodeDescription;
import forja.protocol.NodeKind;
import forja.protocol.NoteAnchor;
import forja.protocol.NotePlace;
import forja.protocol.TraceNode;
import jadx.api.ICodeInfo;
import jadx.api.metadata.annotations.NodeDeclareRef;
import jadx.api.metadata.annotations.NodeEnd;
import jadx.api.plugins.input.data.ICodeReader;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * From a line of the code to what a note on it is tied to, and back (S3-05): a symbol and, inside a
 * method, the address of an instruction. One object per request: it keeps what it read of the code.
 */
final class NotePlaces {

    private static final Logger log = LoggerFactory.getLogger(NotePlaces.class);

    /** The top-level class and those its code and smali hold, by id. */
    private final Map<String, ClassNode> classes = new LinkedHashMap<>();

    private final ClassNode top;
    private final Runnable checkCancelled;

    private NotePlaces(ClassNode top, Runnable checkCancelled) {
        this.top = top;
        this.checkCancelled = checkCancelled;
        classes.put(Ids.of(top), top);
        var inside = new java.util.HashSet<ClassNode>();
        top.getInnerAndInlinedClassesRecursive(inside);
        inside.stream()
                .sorted(Comparator.comparing(ClassNode::getRawName))
                .forEach(c -> classes.put(Ids.of(c), c));
    }

    // --- Java ------------------------------------------------------------------------------------

    /**
     * A class, method or field as the Java writes it.
     *
     * @param pos where its name is
     * @param end where its body closes, or {@code pos} with no body
     * @param statements the addresses of a method's statements, by place
     */
    private record Written(
            String id, int pos, int end, boolean method, TreeMap<Integer, Integer> statements) {}

    private static final class Java {
        final String code;
        final Map<String, Written> byId = new LinkedHashMap<>();

        Java(String code) {
            this.code = code;
        }

        int lineStart(int pos) {
            return code.lastIndexOf('\n', pos - 1) + 1;
        }

        int lineEnd(int pos) {
            int nl = code.indexOf('\n', pos);
            return nl < 0 ? code.length() : nl;
        }

        /** Whether a statement starts on the line of {@code pos}. */
        boolean startsStatement(int pos) {
            int start = lineStart(pos);
            int end = lineEnd(pos);
            return byId.values().stream()
                    .anyMatch(w -> {
                        Integer at = w.statements().ceilingKey(start);
                        return at != null && at <= end;
                    });
        }

        /** The first character of the line of {@code pos} that is not a space. */
        int text(int pos) {
            int i = lineStart(pos);
            while (i < code.length() && code.charAt(i) == ' ') i++;
            return i;
        }
    }

    private Java java(ICodeInfo info) {
        var out = new Java(info.getCodeStr());
        var declared = new HashMap<String, Integer>(); // enum values included
        for (CodeAnnotation a : Annotations.of(top, info)) {
            if (a.declaration() && !a.kind().equals(NodeKind.LOCAL)) {
                declared.putIfAbsent(a.nodeId(), a.start());
            }
        }
        var bridges = new TraceCode.Bridges(MethodCode::new);
        var ends = new HashMap<Integer, Integer>(); // by the place of the declaration
        var methods = new HashMap<Integer, MethodNode>();
        var open = new ArrayList<Integer>();
        var marks = FlowText.Marks.of(info);
        for (var e : marks.all().entrySet()) {
            if (e.getValue() instanceof NodeDeclareRef d && FlowText.hasEnd(d.getNode())) {
                open.add(e.getKey());
            } else if (e.getValue() instanceof NodeEnd && !open.isEmpty()) {
                ends.put(open.removeLast(), e.getKey());
            }
            if (e.getValue() instanceof NodeDeclareRef d && d.getNode() instanceof MethodNode m) {
                methods.put(e.getKey(), m);
            }
        }
        for (var e : declared.entrySet()) {
            int pos = e.getValue();
            MethodNode m = methods.get(pos);
            String id = e.getKey();
            TreeMap<Integer, Integer> statements = new TreeMap<>();
            if (m != null) {
                // jadx may write what a bridge calls in the bridge's place.
                MethodNode real = bridges.real(m);
                if (real != m && !declared.containsKey(Ids.of(real))) {
                    m = real;
                    id = Ids.of(real);
                }
                statements = FlowText.statements(out.code, marks, m, bridges::real);
            }
            checkCancelled.run();
            out.byId.put(
                    id, new Written(id, pos, ends.getOrDefault(pos, pos), m != null, statements));
        }
        return out;
    }

    static NoteAnchor anchorInJava(
            ClassNode top, ICodeInfo info, int position, Runnable checkCancelled) {
        var places = new NotePlaces(top, checkCancelled);
        Java java = places.java(info);
        int ls = java.lineStart(Math.clamp(position, 0, java.code.length()));
        int le = java.lineEnd(ls);

        // The first statement that starts on the line.
        Written method = null;
        int first = Integer.MAX_VALUE;
        for (Written w : java.byId.values()) {
            Integer pos = w.statements().ceilingKey(ls);
            if (pos != null && pos <= le && pos < first) {
                first = pos;
                method = w;
            }
        }
        if (method != null) return new NoteAnchor(method.id(), method.statements().get(first));

        Written around = null; // the innermost body that holds the line
        Written below = null; // the next declaration
        for (Written w : java.byId.values()) {
            if (w.pos() >= ls && w.pos() <= le) {
                if (below == null || below.pos() > le || w.pos() < below.pos()) below = w;
                continue;
            }
            // An anonymous class starts in the middle of a statement: its closing lines are
            // the method's.
            if (w.pos() < ls
                    && w.end() >= ls
                    && (around == null || w.pos() > around.pos())
                    && (w.method() || !java.startsStatement(w.pos()))) {
                around = w;
            }
            if (w.pos() > le && (below == null || w.pos() < below.pos())) below = w;
        }
        if (below != null && below.pos() <= le) return new NoteAnchor(below.id(), null);
        if (around != null && around.method()) {
            var before = around.statements().lowerEntry(ls);
            return new NoteAnchor(around.id(), before == null ? null : before.getValue());
        }
        // An annotation or a comment over a declaration is part of it.
        if (below != null && headerOf(java, ls, below.pos())) {
            return new NoteAnchor(below.id(), null);
        }
        return new NoteAnchor(around == null ? Ids.of(top) : around.id(), null);
    }

    /** Whether the lines from {@code line} to the declaration at {@code pos} are its header. */
    private static boolean headerOf(Java java, int line, int pos) {
        for (int at = line; at < java.lineStart(pos); at = java.lineEnd(at) + 1) {
            String text = java.code.substring(at, java.lineEnd(at)).strip();
            if (text.isEmpty()) return false;
            boolean note = text.startsWith("@") || text.startsWith("/") || text.startsWith("*");
            if (!note && (text.endsWith(";") || text.endsWith("{") || text.equals("}"))) {
                return false;
            }
        }
        return true;
    }

    static List<NotePlace> placesInJava(
            ClassNode top, ICodeInfo info, List<NoteAnchor> anchors, Runnable checkCancelled) {
        var places = new NotePlaces(top, checkCancelled);
        Java java = places.java(info);
        var out = new ArrayList<NotePlace>(anchors.size());
        for (NoteAnchor anchor : anchors) {
            checkCancelled.run();
            out.add(places.inJava(java, anchor));
        }
        return out;
    }

    private @Nullable NotePlace inJava(Java java, NoteAnchor anchor) {
        Target target = target(anchor);
        if (target == null) return null;
        Written written = java.byId.get(anchor.node());
        if (written == null) {
            // A method jadx does not write (a bridge, an inlined lambda): its class.
            for (ClassNode c = target.cls; c != null; c = c.isInner() ? c.getParentClass() : null) {
                Written w = java.byId.get(Ids.of(c));
                if (w != null) return new NotePlace(java.text(w.pos()), false);
            }
            Written w = java.byId.get(Ids.of(top));
            return w == null ? null : new NotePlace(java.text(w.pos()), false);
        }
        if (anchor.offset() == null) return new NotePlace(java.text(written.pos()), true);
        // jadx marks a statement with its last instruction: any other is of the next one marked.
        // Past them all, a return that Java leaves out: the last one.
        Map.Entry<Integer, Integer> next = null;
        Map.Entry<Integer, Integer> last = null;
        for (var e : written.statements().entrySet()) {
            int offset = e.getValue();
            if (offset >= anchor.offset() && (next == null || offset < next.getValue())) next = e;
            if (last == null || offset > last.getValue()) last = e;
        }
        var at = next == null ? last : next;
        if (at == null) return new NotePlace(java.text(written.pos()), false);
        return new NotePlace(java.text(at.getKey()), at.getValue().equals(anchor.offset()));
    }

    /** What an anchor names, if it is of this top-level class. */
    private record Target(ClassNode cls, @Nullable MethodNode method) {}

    private @Nullable Target target(NoteAnchor anchor) {
        String node = anchor.node();
        int arrow = node.indexOf("->");
        ClassNode cls = classes.get(arrow < 0 ? node : node.substring(0, arrow));
        if (cls == null) return null;
        if (arrow < 0) return anchor.offset() == null ? new Target(cls, null) : null;
        String member = node.substring(arrow + 2);
        if (member.indexOf('(') >= 0) {
            MethodNode m = cls.searchMethodByShortId(member);
            return m == null ? null : new Target(cls, m);
        }
        boolean field = cls.searchFieldByShortId(member) != null;
        return field && anchor.offset() == null ? new Target(cls, null) : null;
    }

    // --- Smali -----------------------------------------------------------------------------------

    /** A declaration of the smali: where its name's line is, and the instructions of a method. */
    private static final class Declared {
        final String id;
        final int line;
        int end;
        final @Nullable MethodNode method;
        final int body; // where the lines after the declaration start

        Declared(String id, int line, int end, @Nullable MethodNode method) {
            this.id = id;
            this.line = line;
            this.end = end;
            this.method = method;
            this.body = end + 1;
        }
    }

    /** The declarations, in order: what is inside one comes after it. */
    private List<Declared> smaliDeclarations(String smali) {
        var byName = new HashMap<String, ClassNode>(); // as baksmali writes them
        classes.forEach((id, cls) -> byName.put(FlowText.written(id), cls));
        var out = new ArrayList<Declared>();
        var members = new HashMap<String, Object>(); // of the class being read, as written
        ClassNode cls = null;
        Declared open = null; // a method, or a field that may have annotations
        boolean annotated = false;
        for (int at = 0; at < smali.length(); ) {
            int nl = smali.indexOf('\n', at);
            int end = nl < 0 ? smali.length() : nl;
            String text = smali.substring(at, end).strip();
            if (open != null && open.method != null) {
                open.end = end;
                if (text.equals(".end method")) open = null;
            } else if (open != null && !text.isEmpty()) {
                // A field goes on past its line only with annotations, up to `.end field`.
                annotated |= text.startsWith(".annotation ");
                if (annotated) open.end = end;
                if (!annotated || text.equals(".end field")) open = null;
            }
            if (text.startsWith(".class ")) {
                cls = suffix(text, byName);
                members.clear();
                if (cls != null) {
                    out.add(new Declared(Ids.of(cls), at, end, null));
                    for (MethodNode m : cls.getMethods()) {
                        members.put(FlowText.written(m.getMethodInfo().getShortId()), m);
                    }
                    for (FieldNode f : cls.getFields()) {
                        members.put(FlowText.written(f.getFieldInfo().getShortId()), f);
                    }
                }
            } else if (cls != null && text.startsWith(".method ")) {
                if (suffix(text, members) instanceof MethodNode m) {
                    open = new Declared(Ids.of(m), at, end, m);
                    out.add(open);
                }
            } else if (cls != null && text.startsWith(".field ")) {
                int value = text.indexOf(" = ");
                if (suffix(value < 0 ? text : text.substring(0, value), members)
                        instanceof FieldNode f) {
                    annotated = false;
                    open = new Declared(Ids.of(f), at, end, null);
                    out.add(open);
                } else {
                    open = null;
                }
            }
            at = end + 1;
        }
        return out;
    }

    /** What the last words of a directive name; names with spaces are in backticks. */
    private static <T> @Nullable T suffix(String text, Map<String, T> names) {
        for (int i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) {
            T found = names.get(text.substring(i + 1));
            if (found != null) return found;
        }
        return null;
    }

    /** The instructions of a method: the line of each and its address. */
    private record Instructions(List<Integer> starts, List<Integer> offsets) {}

    private final Map<String, Instructions> instructions = new HashMap<>();

    /** Empty if the smali and the bytecode do not list the same ones. */
    private Instructions instructions(String smali, Declared method) {
        return instructions.computeIfAbsent(
                method.id,
                id -> {
                    checkCancelled.run();
                    var none = new Instructions(List.of(), List.of());
                    var lines = FlowText.body(smali, method.body);
                    var offsets = offsets(method.method);
                    if (lines == null || offsets == null || lines.size() != offsets.size())
                        return none;
                    var starts = new ArrayList<Integer>();
                    var at = new ArrayList<Integer>();
                    for (int i = 0; i < lines.size(); i++) {
                        if (lines.get(i).payload()) continue;
                        List<FlowLine> own = lines.get(i).lines();
                        starts.add(own.getLast().start());
                        at.add(offsets.get(i));
                    }
                    return new Instructions(starts, at);
                });
    }

    /** The address of each instruction, data included; null if they cannot be read. */
    private static @Nullable List<Integer> offsets(MethodNode mth) {
        ICodeReader reader = mth.getCodeReader();
        if (reader == null) return null;
        var out = new ArrayList<Integer>();
        try {
            // A copy: jadx or another request may be reading it.
            reader.copy()
                    .visitInstructions(insn -> {
                        insn.decode();
                        out.add(insn.getOffset());
                    });
        } catch (RuntimeException e) {
            log.warn("Cannot read the bytecode of {}", mth, e);
            return null;
        }
        return out;
    }

    private static int textAt(String code, int line) {
        int i = line;
        while (i < code.length() && code.charAt(i) == ' ') i++;
        return i;
    }

    static NoteAnchor anchorInSmali(
            ClassNode top, String smali, int position, Runnable checkCancelled) {
        var places = new NotePlaces(top, checkCancelled);
        int ls = smali.lastIndexOf('\n', Math.clamp(position, 0, smali.length()) - 1) + 1;
        Declared around = null;
        Declared cls = null;
        for (Declared d : places.smaliDeclarations(smali)) {
            if (d.line > ls) break;
            if (d.id.indexOf("->") < 0) cls = d;
            if (ls <= d.end) around = d;
        }
        if (around == null) around = cls;
        if (around == null) return new NoteAnchor(Ids.of(top), null);
        if (around.method != null && ls > around.line) {
            Instructions in = places.instructions(smali, around);
            if (!in.starts.isEmpty()) {
                // A label or a directive: the next one. Past the last: the last.
                int i = 0;
                while (i < in.starts.size() - 1 && in.starts.get(i) < ls) i++;
                return new NoteAnchor(around.id, in.offsets.get(i));
            }
        }
        return new NoteAnchor(around.id, null);
    }

    static List<NotePlace> placesInSmali(
            ClassNode top, String smali, List<NoteAnchor> anchors, Runnable checkCancelled) {
        var places = new NotePlaces(top, checkCancelled);
        var declared = new HashMap<String, Declared>();
        for (Declared d : places.smaliDeclarations(smali)) declared.putIfAbsent(d.id, d);
        var out = new ArrayList<NotePlace>(anchors.size());
        for (NoteAnchor anchor : anchors) {
            checkCancelled.run();
            out.add(places.inSmali(smali, declared, anchor));
        }
        return out;
    }

    private @Nullable NotePlace inSmali(
            String smali, Map<String, Declared> declared, NoteAnchor anchor) {
        Target target = target(anchor);
        if (target == null) return null;
        Declared d = declared.get(anchor.node());
        if (d == null) {
            Declared cls = declared.get(Ids.of(target.cls));
            return cls == null ? null : new NotePlace(textAt(smali, cls.line), false);
        }
        if (anchor.offset() == null) return new NotePlace(textAt(smali, d.line), true);
        Instructions in = instructions(smali, d);
        int best = -1;
        for (int i = 0; i < in.offsets.size(); i++) {
            if (in.offsets.get(i) <= anchor.offset()) best = i;
        }
        if (best < 0) return new NotePlace(textAt(smali, d.line), false);
        return new NotePlace(in.starts.get(best), in.offsets.get(best).equals(anchor.offset()));
    }

    // --- Names -----------------------------------------------------------------------------------

    /**
     * @param cls the class that declares it
     * @param top the top-level one that holds it
     */
    static @Nullable NodeDescription describe(
            String id, ClassNode cls, ClassNode top, List<ClassNode> held) {
        int arrow = id.indexOf("->");
        var info = cls.getClassInfo();
        String owner = info.getAliasNameWithoutPackage();
        String classId = Ids.of(top);
        String topName = top.getClassInfo().getAliasNameWithoutPackage();
        String pkg = top.getClassInfo().getAliasPkg();
        int rank = held.indexOf(cls) * 1_000_000;
        if (arrow < 0) {
            return new NodeDescription(
                    id,
                    PackageTree.kindOf(cls),
                    info.getAliasShortName(),
                    owner,
                    classId,
                    topName,
                    pkg,
                    null,
                    rank,
                    Headers.of(cls));
        }
        String member = id.substring(arrow + 2);
        if (member.indexOf('(') < 0) {
            FieldNode f = cls.searchFieldByShortId(member);
            if (f == null) return null;
            return new NodeDescription(
                    id,
                    Annotations.fieldKind(f),
                    f.getAlias(),
                    owner,
                    classId,
                    topName,
                    pkg,
                    null,
                    rank + 1 + cls.getFields().indexOf(f),
                    Headers.of(f));
        }
        MethodNode m = cls.searchMethodByShortId(member);
        if (m == null) return null;
        var mi = m.getMethodInfo();
        String kind =
                switch (mi.getName()) {
                    case "<init>" -> TraceNode.CONSTRUCTOR;
                    case "<clinit>" -> TraceNode.INITIALIZER;
                    default -> TraceNode.METHOD;
                };
        String name = kind.equals(TraceNode.CONSTRUCTOR) ? info.getAliasShortName() : mi.getAlias();
        return new NodeDescription(
                id,
                kind,
                name,
                owner,
                classId,
                topName,
                pkg,
                Headers.parameters(m.root(), mi.getArgumentsTypes()),
                rank + 1 + cls.getFields().size() + cls.getMethods().indexOf(m),
                Headers.of(m, kind));
    }

    /** The top-level class first, then those its code holds, by name. */
    static List<ClassNode> held(ClassNode top) {
        return List.copyOf(new NotePlaces(top, () -> {}).classes.values());
    }
}
