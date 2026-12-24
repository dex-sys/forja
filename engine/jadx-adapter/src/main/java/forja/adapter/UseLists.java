package forja.adapter;

import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The methods that use each method and field, as jadx found them when it opened the APK. Its own
 * lists change as it decompiles: a function of the compiler ({@code access$…}) that it writes in
 * place of its calls is taken out of them, and forgets who called it. What reads the bytecode needs
 * the ones that match it.
 */
final class UseLists {
    private final Map<MethodNode, List<MethodNode>> methods = new HashMap<>();
    private final Map<FieldNode, List<MethodNode>> fields = new HashMap<>();

    /** To be made before anything is decompiled. */
    UseLists(RootNode root) {
        for (ClassNode cls : root.getClasses()) {
            for (MethodNode m : cls.getMethods()) {
                if (!m.getUseIn().isEmpty()) methods.put(m, List.copyOf(m.getUseIn()));
            }
            for (FieldNode f : cls.getFields()) {
                if (!f.getUseIn().isEmpty()) fields.put(f, List.copyOf(f.getUseIn()));
            }
        }
    }

    List<MethodNode> of(MethodNode mth) {
        return methods.getOrDefault(mth, List.of());
    }

    List<MethodNode> of(FieldNode fld) {
        return fields.getOrDefault(fld, List.of());
    }
}
