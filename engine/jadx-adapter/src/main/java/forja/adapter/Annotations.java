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
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.PackageNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Turns jadx's code metadata into {@link CodeAnnotation}s. jadx only records where a symbol starts;
 * the end is found by reading the identifier in the code.
 */
final class Annotations {
    private Annotations() {}

    static List<CodeAnnotation> of(ICodeInfo info) {
        String code = info.getCodeStr();
        Map<Integer, ICodeAnnotation> map = info.getCodeMetadata().getAsMap();
        List<CodeAnnotation> out = new ArrayList<>(map.size());
        for (Map.Entry<Integer, ICodeAnnotation> e : map.entrySet()) {
            CodeAnnotation a = convert(code, e.getKey(), e.getValue());
            if (a != null) out.add(a);
        }
        out.sort((x, y) -> Integer.compare(x.start(), y.start()));
        return out;
    }

    private static CodeAnnotation convert(String code, int pos, ICodeAnnotation ann) {
        if (pos < 0 || pos >= code.length()) return null;
        return switch (ann) {
            case NodeDeclareRef d -> node(code, pos, d.getNode(), true);
            case VarRef ref -> local(code, pos, ref.getRefPos(), false);
            case ICodeNodeRef ref -> node(code, pos, ref, false);
            // OFFSET (bytecode offsets) and END (end of a method or class) are not symbols.
            default -> null;
        };
    }

    private static CodeAnnotation node(String code, int pos, ICodeNodeRef ref, boolean decl) {
        return switch (ref) {
            case ClassNode cls -> classAt(code, pos, cls, decl);
            case MethodNode mth -> at(code, pos, NodeKind.METHOD, Ids.of(mth), decl);
            case FieldNode fld -> at(code, pos, NodeKind.FIELD, Ids.of(fld), decl);
            case PackageNode pkg -> packageAt(code, pos, pkg, decl);
            case VarNode var -> local(code, pos, var.getDefPosition(), true);
            default -> null;
        };
    }

    /** A class can be printed by its short name or fully qualified. */
    private static CodeAnnotation classAt(String code, int pos, ClassNode cls, boolean decl) {
        String full = cls.getClassInfo().getAliasFullName();
        int end =
                code.startsWith(full, pos) && !isIdentPart(code, pos + full.length())
                        ? pos + full.length()
                        : identEnd(code, pos);
        return end > pos ? new CodeAnnotation(pos, end, NodeKind.CLASS, Ids.of(cls), decl) : null;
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

    private static int identEnd(String code, int pos) {
        if (pos >= code.length() || !Character.isJavaIdentifierStart(code.charAt(pos))) {
            return pos;
        }
        int end = pos + 1;
        while (isIdentPart(code, end)) end++;
        return end;
    }

    private static boolean isIdentPart(String code, int pos) {
        return pos < code.length() && Character.isJavaIdentifierPart(code.charAt(pos));
    }
}
