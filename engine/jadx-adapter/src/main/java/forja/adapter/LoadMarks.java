package forja.adapter;

import jadx.api.CommentsLevel;
import jadx.api.ICodeInfo;
import jadx.api.plugins.input.data.attributes.IJadxAttribute;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.attributes.AType;
import jadx.core.dex.attributes.AttrNode;
import jadx.core.dex.attributes.nodes.JadxCommentsAttr;
import jadx.core.dex.info.AccessInfo;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.ProcessState;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.UnaryOperator;

/**
 * What jadx marks on classes, methods and fields while it loads the APK, once, and drops with their
 * code every time it unloads a class (#165): which class goes inside another, which methods are
 * accessors, why something was renamed. Without it the class decompiled again is written otherwise,
 * its anonymous classes apart.
 *
 * <p>All the code is asked for here, and all the unloading done: see {@link #code} and {@link
 * #unload}.
 */
final class LoadMarks {

    private static final AFlag[] FLAGS = AFlag.values();

    /**
     * The attributes jadx's loading sets and unloading drops, but for the comments. They do not
     * change once loaded, so the nodes get back the same object.
     */
    private static final List<AType<? extends IJadxAttribute>> ATTRIBUTES =
            List.of(
                    AType.INLINED,
                    AType.RENAME_REASON,
                    AType.CLASS_TYPE_VARS,
                    AType.METHOD_TYPE_VARS);

    /** What was on a node; shared by all the nodes with the same. */
    private record Marks(
            Set<AFlag> flags,
            List<IJadxAttribute> attributes,
            Map<CommentsLevel, Set<String>> comments) {

        boolean isEmpty() {
            return flags.isEmpty() && attributes.isEmpty() && comments.isEmpty();
        }
    }

    private record Marked(AttrNode node, Marks marks) {

        void restore() {
            for (AFlag flag : marks.flags()) {
                if (!node.contains(flag)) node.add(flag);
            }
            for (IJadxAttribute attribute : marks.attributes()) {
                if (!node.contains(attribute.getAttrType())) node.addAttr(attribute);
            }
            if (!marks.comments().isEmpty() && !node.contains(AType.JADX_COMMENTS)) {
                var comments = new JadxCommentsAttr();
                marks.comments().forEach((l, texts) -> texts.forEach(t -> comments.add(l, t)));
                node.addAttr(comments);
            }
        }
    }

    private static final Marked[] NONE = {};

    /** By the class they are in, inner or not; only the classes with something marked. */
    private final Map<ClassNode, Marked[]> byClass = new HashMap<>();

    /**
     * The access each class and its methods had, in the order of the class. jadx opens up for good
     * the private ones that others use, but the comment that says so goes with the code.
     */
    private final Map<ClassNode, AccessInfo[]> access = new HashMap<>();

    /** To be made before anything is decompiled. */
    LoadMarks(Collection<ClassNode> classes) {
        var seen = new HashMap<Marks, Marks>();
        UnaryOperator<Marks> shared = m -> seen.computeIfAbsent(m, k -> k);
        for (ClassNode cls : classes) {
            var marked = new ArrayList<Marked>();
            save(cls, marked, shared);
            for (AttrNode mth : cls.getMethods()) save(mth, marked, shared);
            for (AttrNode fld : cls.getFields()) save(fld, marked, shared);
            if (!marked.isEmpty()) byClass.put(cls, marked.toArray(new Marked[0]));
            access.put(cls, accessOf(cls));
        }
    }

    private static AccessInfo[] accessOf(ClassNode cls) {
        List<MethodNode> methods = cls.getMethods();
        var out = new AccessInfo[methods.size() + 1];
        out[0] = cls.getAccessFlags();
        for (int i = 1; i < out.length; i++) out[i] = methods.get(i - 1).getAccessFlags();
        return out;
    }

    private static void save(AttrNode node, List<Marked> out, UnaryOperator<Marks> shared) {
        if (node.isAttrStorageEmpty()) return;
        var flags = EnumSet.noneOf(AFlag.class);
        for (AFlag flag : FLAGS) {
            if (node.contains(flag)) flags.add(flag);
        }
        var attributes = new ArrayList<IJadxAttribute>(0);
        for (var type : ATTRIBUTES) {
            IJadxAttribute attribute = node.get(type);
            if (attribute != null) attributes.add(attribute);
        }
        var marks = new Marks(flags, List.copyOf(attributes), commentsOf(node));
        if (!marks.isEmpty()) out.add(new Marked(node, shared.apply(marks)));
    }

    /** A copy: jadx adds to them while it decompiles. */
    private static Map<CommentsLevel, Set<String>> commentsOf(AttrNode node) {
        JadxCommentsAttr attr = node.get(AType.JADX_COMMENTS);
        if (attr == null) return Map.of();
        var out = new EnumMap<CommentsLevel, Set<String>>(CommentsLevel.class);
        attr.getComments().forEach((level, texts) -> out.put(level, new LinkedHashSet<>(texts)));
        return Collections.unmodifiableMap(out);
    }

    /**
     * The code of a top-level class, from the cache or decompiled now: jadx unloads it as soon as
     * it is written. Under the lock jadx takes to decompile it, so that nobody decompiles it
     * without its marks.
     */
    ICodeInfo code(ClassNode top) {
        synchronized (top) {
            ICodeInfo info = top.getCode();
            if (top.getState() == ProcessState.GENERATED_AND_UNLOADED) restore(top);
            return info;
        }
    }

    /** Unloads a class but for its marks. With nothing decompiling. */
    void unload(ClassNode cls) {
        cls.unload();
        restore(cls);
    }

    /** Puts back what is missing, in the classes that jadx unloads with this one. */
    private void restore(ClassNode cls) {
        for (Marked m : byClass.getOrDefault(cls, NONE)) m.restore();
        AccessInfo[] was = access.get(cls);
        List<MethodNode> methods = cls.getMethods();
        if (was != null && was.length == methods.size() + 1) {
            sayOpened(cls, was[0], cls.getAccessFlags());
            for (int i = 1; i < was.length; i++) {
                MethodNode mth = methods.get(i - 1);
                // Of an enum's constructors jadx takes the access off, and says nothing.
                if (cls.isEnum() && mth.isConstructor()) continue;
                sayOpened(mth, was[i], mth.getAccessFlags());
            }
        }
        for (ClassNode inner : cls.getInnerClasses()) restore(inner);
    }

    /** The comment of jadx's {@code FixAccessModifiers}, word for word. */
    private static void sayOpened(AttrNode node, AccessInfo was, AccessInfo now) {
        if (was == now || was.getVisibility().rawValue() == now.getVisibility().rawValue()) return;
        JadxCommentsAttr.add(
                node,
                CommentsLevel.INFO,
                "Access modifiers changed from: " + was.visibilityName());
    }

    /** How many classes, methods and fields have marks (for tests and diagnostics). */
    int size() {
        return byClass.values().stream().mapToInt(m -> m.length).sum();
    }
}
