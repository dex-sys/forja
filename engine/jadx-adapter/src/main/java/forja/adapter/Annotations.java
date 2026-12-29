package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import jadx.api.ICodeInfo;
import jadx.api.metadata.ICodeAnnotation;
import jadx.api.metadata.ICodeNodeRef;
import jadx.api.metadata.annotations.NodeDeclareRef;
import jadx.api.metadata.annotations.VarNode;
import jadx.api.metadata.annotations.VarRef;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.PackageNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Turns jadx's code metadata into {@link CodeAnnotation}s. jadx only records where a symbol starts;
 * the end is found by reading the identifier in the code.
 */
final class Annotations {
    /** jadx's indentation step. */
    private static final String INDENT = "    ";

    private Annotations() {}

    /** The annotations of {@code top}'s code (its inner classes included). */
    static List<CodeAnnotation> of(ClassNode top, ICodeInfo info) {
        String code = info.getCodeStr();
        Map<Integer, ICodeAnnotation> map = info.getCodeMetadata().getAsMap();
        List<CodeAnnotation> out = new ArrayList<>(map.size());
        for (Map.Entry<Integer, ICodeAnnotation> e : map.entrySet()) {
            convert(out, code, e.getKey(), e.getValue());
        }
        renameIds(out, map);
        enumValues(out, code, top, declarations(out));
        out.sort((x, y) -> Integer.compare(x.start(), y.start()));
        return out;
    }

    /** Gives each occurrence of a variable what {@code node/rename} takes for it. */
    private static void renameIds(List<CodeAnnotation> out, Map<Integer, ICodeAnnotation> map) {
        Map<String, String> ids = new HashMap<>(); // by local:<offset>
        for (ICodeAnnotation ann : map.values()) {
            Object node = ann instanceof NodeDeclareRef d ? d.getNode() : ann;
            if (node instanceof VarNode var) {
                String id = VarIds.of(var);
                if (id != null) ids.put(NodeIds.ofLocal(var.getDefPosition()), id);
            }
        }
        if (ids.isEmpty()) return;
        out.replaceAll(a -> {
            String id = ids.get(a.nodeId());
            return id == null
                    ? a
                    : new CodeAnnotation(
                            a.start(), a.end(), a.kind(), a.nodeId(), a.declaration(), id);
        });
    }

    /** Where jadx declared each symbol, by id. */
    private static Map<String, Integer> declarations(List<CodeAnnotation> out) {
        Map<String, Integer> decls = new HashMap<>();
        for (CodeAnnotation a : out) {
            if (a.declaration()) decls.put(a.nodeId(), a.start());
        }
        return decls;
    }

    /**
     * jadx (1.5.6) prints enum values without marking them as declarations, so they are found in
     * the code: each starts a line one level inside its enum, before any other member. The values
     * are the fields flagged {@code enum} (jadx has dropped the attribute that lists them by now).
     * A value already declared (an enum jadx printed as a class) is left as jadx marked it.
     *
     * <p>One pass over the lines of the enum's body, which stops once every value is found or the
     * body ends: generated classes hold hundreds of enums among tens of thousands of symbols, and
     * this runs on every request, cached code included.
     */
    private static void enumValues(
            List<CodeAnnotation> out, String code, ClassNode cls, Map<String, Integer> decls) {
        for (ClassNode inner : cls.getInnerClasses()) enumValues(out, code, inner, decls);
        if (!cls.getAccessFlags().isEnum()) return;
        Map<String, FieldNode> wanted = new HashMap<>();
        for (FieldNode fld : cls.getFields()) {
            if (fld.getAccessFlags().isEnum() && !decls.containsKey(Ids.of(fld))) {
                wanted.put(fld.getAlias(), fld);
            }
        }
        Integer decl = decls.get(Ids.of(cls));
        int body = wanted.isEmpty() || decl == null ? -1 : code.indexOf('{', decl);
        if (body < 0) return;
        int lineStart = code.lastIndexOf('\n', decl) + 1;
        int indent = lineStart;
        while (indent < decl && code.charAt(indent) == ' ') indent++;
        int depth = indent - lineStart + INDENT.length(); // where the values start
        for (int nl = code.indexOf('\n', body); nl >= 0 && !wanted.isEmpty(); ) {
            int line = nl + 1;
            nl = code.indexOf('\n', line);
            int end = nl < 0 ? code.length() : nl;
            int start = line;
            while (start < end && code.charAt(start) == ' ') start++;
            if (start == end) continue; // blank
            if (start - line < depth) return; // the end of the enum
            if (start - line > depth) continue; // inside a value's body
            int stop = partsEnd(code, start);
            FieldNode fld = wanted.remove(code.substring(start, stop));
            if (fld != null) {
                out.add(new CodeAnnotation(start, stop, fieldKind(fld), Ids.of(fld), true));
            }
        }
    }

    private static void convert(
            List<CodeAnnotation> out, String code, int pos, ICodeAnnotation ann) {
        if (pos < 0 || pos >= code.length()) return;
        switch (ann) {
            case NodeDeclareRef d -> node(out, code, pos, d.getNode(), true);
            case VarRef ref -> add(out, local(code, pos, ref.getRefPos(), false));
            case ICodeNodeRef ref -> node(out, code, pos, ref, false);
            // OFFSET (bytecode offsets) and END (end of a method or class) are not symbols.
            default -> {}
        }
    }

    private static void node(
            List<CodeAnnotation> out, String code, int pos, ICodeNodeRef ref, boolean decl) {
        switch (ref) {
            case ClassNode cls -> classAt(out, code, pos, cls, decl);
            case MethodNode mth -> {
                // `new Foo()`: decompiling related classes at the same time, jadx sometimes marks
                // Foo as its constructor instead of the class (a race: it keeps one annotation per
                // offset). Report it as the class, so the result is always the same.
                boolean newCall = !decl && mth.getMethodInfo().isConstructor();
                if (!(newCall && classChainAt(out, code, pos, mth.getParentClass(), false))) {
                    add(out, at(code, pos, NodeKind.METHOD, Ids.of(mth), decl));
                }
            }
            case FieldNode fld -> add(out, at(code, pos, fieldKind(fld), Ids.of(fld), decl));
            case PackageNode pkg -> add(out, packageAt(code, pos, pkg, decl));
            case VarNode var -> add(out, local(code, pos, var.getDefPosition(), true));
            default -> {}
        }
    }

    /** {@code static final} fields are constants (enum values included), coloured as numbers. */
    static String fieldKind(FieldNode fld) {
        var flags = fld.getAccessFlags();
        return flags.isStatic() && flags.isFinal() ? NodeKind.CONSTANT : NodeKind.FIELD;
    }

    private static void add(List<CodeAnnotation> out, CodeAnnotation a) {
        if (a != null) out.add(a);
    }

    /**
     * A class may be printed as {@code Inner}, {@code Outer.Inner} or {@code com.a.Outer.Inner};
     * jadx marks only where the name starts. Each class in the name gets its own annotation, so
     * {@code Outer} leads to Outer and {@code Inner} to Inner. The package part is not annotated.
     */
    private static void classAt(
            List<CodeAnnotation> out, String code, int pos, ClassNode cls, boolean decl) {
        // Its code never writes `package-info`: jadx declares it on the `package` keyword.
        if (decl && cls.contains(AFlag.PACKAGE_INFO)) return;
        if (!classChainAt(out, code, pos, cls, decl)) {
            // Anything else (the `new` of an anonymous class): mark the word where jadx points.
            add(out, at(code, pos, NodeKind.CLASS, Ids.of(cls), decl));
        }
    }

    /** Annotates the (maybe qualified) name of {@code cls} at {@code pos}, if it is there. */
    private static boolean classChainAt(
            List<CodeAnnotation> out, String code, int pos, ClassNode cls, boolean decl) {
        List<ClassNode> chain = enclosingChain(cls);
        String pkg = cls.getClassInfo().getAliasPkg();
        int start = pos;
        if (!pkg.isEmpty() && code.startsWith(pkg + ".", pos)) start = pos + pkg.length() + 1;
        for (int first = 0; first < chain.size(); first++) {
            List<ClassNode> printed = chain.subList(first, chain.size());
            if (matches(code, start, printed)) {
                int at = start;
                for (ClassNode c : printed) {
                    int end = at + shortName(c).length();
                    boolean last = c == cls;
                    out.add(new CodeAnnotation(at, end, NodeKind.CLASS, Ids.of(c), decl && last));
                    at = end + 1;
                }
                return true;
            }
        }
        return false;
    }

    /** From the top-level class down to {@code cls}. */
    private static List<ClassNode> enclosingChain(ClassNode cls) {
        var chain = new ArrayDeque<ClassNode>();
        ClassNode c = cls;
        chain.addFirst(c);
        while (c.isInner() && c.getParentClass() != null && c.getParentClass() != c) {
            c = c.getParentClass();
            chain.addFirst(c);
        }
        return List.copyOf(chain);
    }

    /** Whether {@code code} has {@code A.B.C} (the names of {@code chain}) at {@code pos}. */
    private static boolean matches(String code, int pos, List<ClassNode> chain) {
        int at = pos;
        for (int i = 0; i < chain.size(); i++) {
            String name = shortName(chain.get(i));
            if (!code.startsWith(name, at)) return false;
            at += name.length();
            if (i < chain.size() - 1) {
                if (at >= code.length() || code.charAt(at) != '.') return false;
                at++;
            }
        }
        return !isIdentPart(code, at);
    }

    private static String shortName(ClassNode cls) {
        return cls.getClassInfo().getAliasShortName();
    }

    private static CodeAnnotation packageAt(String code, int pos, PackageNode pkg, boolean decl) {
        String full = pkg.getAliasPkgInfo().getFullName();
        int end = code.startsWith(full, pos) ? pos + full.length() : identEnd(code, pos);
        return end > pos ? new CodeAnnotation(pos, end, NodeKind.PACKAGE, Ids.of(pkg), decl) : null;
    }

    private static CodeAnnotation local(String code, int pos, int declPos, boolean decl) {
        return at(code, pos, NodeKind.LOCAL, NodeIds.ofLocal(declPos), decl);
    }

    private static CodeAnnotation at(String code, int pos, String kind, String id, boolean decl) {
        int end = identEnd(code, pos);
        return end > pos ? new CodeAnnotation(pos, end, kind, id, decl) : null;
    }

    /** By code point: a name may hold letters outside the BMP, two chars each (S2-21). */
    static int identEnd(String code, int pos) {
        if (pos >= code.length() || !Character.isJavaIdentifierStart(code.codePointAt(pos))) {
            return pos;
        }
        return partsEnd(code, pos + Character.charCount(code.codePointAt(pos)));
    }

    private static int partsEnd(String code, int pos) {
        int end = pos;
        while (isIdentPart(code, end)) end += Character.charCount(code.codePointAt(end));
        return end;
    }

    private static boolean isIdentPart(String code, int pos) {
        return pos < code.length() && Character.isJavaIdentifierPart(code.codePointAt(pos));
    }
}
