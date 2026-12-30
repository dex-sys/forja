package forja.adapter;

import jadx.api.CommentsLevel;
import jadx.api.ICodeInfo;
import jadx.api.impl.SimpleCodeInfo;
import jadx.api.plugins.input.data.attributes.IJadxAttribute;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.attributes.AType;
import jadx.core.dex.attributes.AttrNode;
import jadx.core.dex.attributes.nodes.JadxCommentsAttr;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.ProcessState;
import jadx.core.dex.nodes.RootNode;
import jadx.core.dex.visitors.AbstractVisitor;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

/**
 * What jadx marks on classes, methods and fields while it loads the APK, once, and drops with their
 * code every time it unloads a class (#165): which class goes inside another, which methods are
 * accessors, why something was renamed. Without it the class decompiled again is written otherwise,
 * its anonymous classes apart.
 *
 * <p>They are put back as the first of jadx's passes over a class: under its lock, so whoever
 * processes it, for itself or as a dependency of another, finds them. And after unloading it, for
 * who reads a class without processing it: all the code is asked for, and all the unloading done,
 * in {@link #code} and {@link #unload}.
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
            // A set: what is there already is not said twice.
            marks.comments()
                    .forEach((l, texts) -> texts.forEach(t -> JadxCommentsAttr.add(node, l, t)));
        }
    }

    private static final Marked[] NONE = {};

    /** By the class they are in, inner or not; only the classes with something marked. */
    private final Map<ClassNode, Marked[]> byClass;

    /**
     * By top-level class, what jadx said of the access it opened up. It opens it for good, but the
     * comment goes with the code, and with nothing left to open it is not said again.
     */
    private final Map<ClassNode, List<Opened>> opened = new ConcurrentHashMap<>();

    /** The start of the comments of jadx's {@code FixAccessModifiers}. */
    private static final String OPENED = "Access modifiers changed from: ";

    private record Opened(AttrNode node, String comment) {}

    /** To be made before anything is decompiled. */
    LoadMarks(RootNode root) {
        var seen = new ConcurrentHashMap<Marks, Marks>();
        // Several at once, for the opening to be short (RNF-02): each only looks at its own class.
        this.byClass =
                root.getClasses().parallelStream()
                        .map(cls -> Map.entry(cls, of(cls, m -> seen.computeIfAbsent(m, k -> k))))
                        .filter(e -> e.getValue().length > 0)
                        .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
        var passes = root.getProcessClasses().getPasses();
        passes.addFirst(new Pass("ForjaRestoreMarks", this::restore));
        passes.addLast(new Pass("ForjaSaveOpened", this::saveOpened));
    }

    private static Marked[] of(ClassNode cls, UnaryOperator<Marks> shared) {
        var marked = new ArrayList<Marked>();
        save(cls, marked, shared);
        for (AttrNode mth : cls.getMethods()) save(mth, marked, shared);
        for (AttrNode fld : cls.getFields()) save(fld, marked, shared);
        return marked.toArray(NONE);
    }

    /** Over a top-level class, with those inside it: jadx processes them together. */
    private static final class Pass extends AbstractVisitor {
        private final String name;
        private final Consumer<ClassNode> action;

        Pass(String name, Consumer<ClassNode> action) {
            this.name = name;
            this.action = action;
        }

        @Override
        public boolean visit(ClassNode cls) {
            action.accept(cls);
            return false;
        }

        @Override
        public String getName() {
            return name;
        }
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
     * it is written.
     */
    ICodeInfo code(ClassNode top) {
        ICodeInfo cached = top.getCodeFromCache();
        if (cached != null) return cached;
        ICodeInfo info = ResourceDecoder.code(top::getCode);
        if (info == null) {
            info = new SimpleCodeInfo("// Forja cannot show this class: its code is too large.\n");
            top.root().getCodeCache().add(top.getRawName(), info);
        }
        synchronized (top.getClassInfo()) {
            // Else another thread is using it, with its marks.
            if (top.getState() == ProcessState.GENERATED_AND_UNLOADED) restore(top);
        }
        return info;
    }

    /** Unloads a class but for its marks. With nothing decompiling. */
    void unload(ClassNode cls) {
        cls.unload();
        restore(cls);
    }

    /** Puts back what is missing, in the classes that jadx unloads with this one. */
    private void restore(ClassNode cls) {
        restoreMarks(cls);
        for (Opened o : opened.getOrDefault(cls.getTopParentClass(), List.of())) {
            JadxCommentsAttr.add(o.node(), CommentsLevel.INFO, o.comment());
        }
    }

    private void restoreMarks(ClassNode cls) {
        for (Marked m : byClass.getOrDefault(cls, NONE)) m.restore();
        for (ClassNode inner : cls.getInnerClasses()) restoreMarks(inner);
    }

    private void saveOpened(ClassNode top) {
        var found = new ArrayList<Opened>(0);
        findOpened(top, found);
        if (!found.isEmpty()) opened.put(top, List.copyOf(found));
    }

    private static void findOpened(ClassNode cls, List<Opened> out) {
        findOpened((AttrNode) cls, out);
        for (AttrNode mth : cls.getMethods()) findOpened(mth, out);
        for (ClassNode inner : cls.getInnerClasses()) findOpened(inner, out);
    }

    private static void findOpened(AttrNode node, List<Opened> out) {
        JadxCommentsAttr attr = node.get(AType.JADX_COMMENTS);
        if (attr == null) return;
        for (String text : attr.getComments().getOrDefault(CommentsLevel.INFO, Set.of())) {
            if (text.startsWith(OPENED)) out.add(new Opened(node, text));
        }
    }
}
