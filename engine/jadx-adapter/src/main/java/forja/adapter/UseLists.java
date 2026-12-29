package forja.adapter;

import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The methods that use each method and field, as jadx found them when it opened the APK. Its own
 * lists change as it decompiles: a function of the compiler ({@code access$…}) that it writes in
 * place of its calls is taken out of them, and forgets who called it. What reads the bytecode needs
 * the ones that match it.
 */
final class UseLists {
    private final Map<MethodNode, List<MethodNode>> methods = new HashMap<>();
    private final Map<FieldNode, List<MethodNode>> fields = new HashMap<>();
    private final Map<ClassNode, List<ClassNode>> classes = new HashMap<>();
    private final Map<ClassNode, List<MethodNode>> classesIn = new HashMap<>();

    /** To be made before anything is decompiled. */
    UseLists(RootNode root) {
        for (ClassNode cls : root.getClasses(true)) {
            if (!cls.getUseIn().isEmpty()) classes.put(cls, List.copyOf(cls.getUseIn()));
            if (!cls.getUseInMth().isEmpty()) classesIn.put(cls, List.copyOf(cls.getUseInMth()));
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

    /**
     * {@code users}, and who calls those the compiler made ({@code access$…}, a lambda's body):
     * they are written where they are used. As jadx found it when it opened the APK and as it says
     * now.
     */
    Set<MethodNode> withCallers(Collection<MethodNode> users) {
        var out = new LinkedHashSet<MethodNode>();
        var pending = new ArrayDeque<>(users);
        while (!pending.isEmpty()) {
            MethodNode mth = pending.removeFirst();
            if (!out.add(mth) || !isMadeByCompiler(mth)) continue;
            pending.addAll(of(mth));
            pending.addAll(mth.getUseIn());
        }
        return out;
    }

    static boolean isMadeByCompiler(MethodNode mth) {
        var flags = mth.getAccessFlags();
        return flags.isSynthetic() || flags.isBridge() || mth.getName().startsWith("lambda$");
    }

    /** The classes that use a class. */
    List<ClassNode> of(ClassNode cls) {
        return classes.getOrDefault(cls, List.of());
    }

    /** The methods that use a class. */
    List<MethodNode> methodsUsing(ClassNode cls) {
        return classesIn.getOrDefault(cls, List.of());
    }
}
