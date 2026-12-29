package forja.adapter;

import forja.protocol.FilterNode;
import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import forja.protocol.Range;
import forja.protocol.TreeFilterResult;
import forja.protocol.TreeNode;
import jadx.api.plugins.input.data.ICodeReader;
import jadx.api.plugins.input.data.IDebugInfo;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.info.AccessInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.ToIntFunction;

/**
 * Packages and classes by level, built once after loading.
 *
 * <ul>
 *   <li>Packages are compacted: a package without classes and with a single subpackage merges with
 *       it ({@code com} + {@code example} shows as {@code com.example}), as in IDEs.
 *   <li>Classes in the default package are grouped under one node with an empty name, last among
 *       the roots: obfuscators leave thousands there ({@code a}, {@code a0}…).
 *   <li>A class holds its inner classes, then its fields, then its methods (S2-20, decision of the
 *       PO), each group in the order jadx writes them: by source line, as in the code. Every member
 *       is listed, the ones the compiler made too (decision of the PO), marked synthetic. Members
 *       are read from the loaded class, without decompiling it.
 *   <li>Inner classes hang from their class. Anonymous and synthetic ones are left out (they are
 *       inlined in their parent's code), but they still have an id for {@code class/code}. Which
 *       ones are visible is decided once, right after loading: decompiling changes jadx's flags,
 *       and the tree must not change under the user's feet.
 *   <li>Structure and ids use raw names; renames (S3-01) only change display names.
 * </ul>
 *
 * <p>Immutable after construction, so it is safe to read from any thread.
 */
final class PackageTree {

    private static final Comparator<String> BY_NAME =
            String.CASE_INSENSITIVE_ORDER.thenComparing(Comparator.naturalOrder());
    private static final Comparator<ClassNode> CLASSES_BY_NAME =
            Comparator.comparing(PackageTree::displayName, BY_NAME);

    /**
     * jadx's order in the code, by source line (a stable sort: without debug info, the order of the
     * dex). jadx only knows a line once it has decompiled the class, so it is read from the debug
     * info, which needs no decompiling. Each line is read once, and only for the class asked for:
     * reading them all when the APK opens would slow it down.
     */
    static <T> List<T> byLine(List<T> items, ToIntFunction<T> line) {
        if (items.size() < 2) return items;
        int[] lines = new int[items.size()];
        Integer[] order = new Integer[items.size()];
        for (int i = 0; i < lines.length; i++) {
            lines[i] = line.applyAsInt(items.get(i));
            order[i] = i;
        }
        Arrays.sort(order, Comparator.comparingInt(i -> lines[i])); // stable
        var out = new ArrayList<T>(lines.length);
        for (int i : order) out.add(items.get(i));
        return out;
    }

    /** A method's first line in the source; 0 without code or debug info. */
    static int sourceLine(MethodNode mth) {
        ICodeReader code = mth.getCodeReader();
        if (code == null) return 0;
        IDebugInfo debug = code.copy().getDebugInfo(); // a copy: other threads may read it
        if (debug == null) return 0;
        int first = 0;
        for (int line : debug.getSourceLineMapping().values()) {
            if (line > 0 && (first == 0 || line < first)) first = line;
        }
        return first;
    }

    /**
     * A class's members as they were right after loading, like its visible inner classes:
     * decompiling, on other threads, changes jadx's lists and flags, and the tree must not change
     * under the user's feet nor read them while they change. That includes the names: jadx renames
     * some methods as it decompiles them (an override takes its parent's name, {@code $values}
     * becomes {@code values}), and Ctrl+N (S2-05) also has the names from loading. The types come
     * from the dex and do not change; how they are written does, and is worked out for each row.
     */
    private static final class Members {
        final List<FieldNode> fields;
        final AccessInfo[] fieldFlags;
        volatile String[] fieldNames; // replaced, never written: the user renames (S3-01)
        final List<MethodNode> methods;
        final AccessInfo[] methodFlags;
        volatile String[] methodNames;

        /** The methods' first lines, read the first time they are needed. */
        private volatile int[] lines;

        Members(ClassNode cls) {
            fields = List.copyOf(cls.getFields());
            fieldFlags = fields.stream().map(FieldNode::getAccessFlags).toArray(AccessInfo[]::new);
            methods = List.copyOf(cls.getMethods());
            fieldNames = fields.stream().map(FieldNode::getAlias).toArray(String[]::new);
            methodFlags =
                    methods.stream().map(MethodNode::getAccessFlags).toArray(AccessInfo[]::new);
            methodNames = methods.stream().map(MethodNode::getAlias).toArray(String[]::new);
        }

        boolean isEmpty() {
            return fields.isEmpty() && methods.isEmpty();
        }

        int[] lines() {
            int[] l = lines;
            if (l == null) {
                l = new int[methods.size()]; // two threads may both read them: the same answer
                for (int i = 0; i < l.length; i++) l[i] = sourceLine(methods.get(i));
                lines = l;
            }
            return l;
        }

        /** The first line of the class: the first of its methods'; 0 if none has one. */
        int firstLine() {
            int first = 0;
            for (int line : lines()) if (line > 0 && (first == 0 || line < first)) first = line;
            return first;
        }

        /** The methods' indices, in the order of the code. */
        List<Integer> methodOrder() {
            int[] l = lines();
            var order = new ArrayList<Integer>(l.length);
            for (int i = 0; i < l.length; i++) order.add(i);
            return byLine(order, i -> l[i]);
        }
    }

    private int firstLine(ClassNode cls) {
        return members(cls).firstLine();
    }

    private Members members(ClassNode cls) {
        Members m = members.get(cls);
        if (m == null) throw new UnknownNodeException(Ids.of(cls));
        return m;
    }

    private static final class Pkg {
        final String fullName; // raw, dotted; "" for the root
        final String segment;
        final TreeMap<String, Pkg> subs = new TreeMap<>(BY_NAME);
        volatile List<ClassNode> classes = new ArrayList<>(); // replaced once built
        int total; // top-level classes here and below

        Pkg(String fullName, String segment) {
            this.fullName = fullName;
            this.segment = segment;
        }
    }

    /** Takes the names the user gave or took back (S3-01); the nodes are the same. */
    void renamed(Collection<ClassNode> renamedClasses, Collection<ClassNode> membersOf) {
        for (ClassNode cls : membersOf) {
            Members m = members.get(cls);
            if (m == null) continue;
            m.fieldNames = m.fields.stream().map(FieldNode::getAlias).toArray(String[]::new);
            m.methodNames = m.methods.stream().map(MethodNode::getAlias).toArray(String[]::new);
        }
        var resort = new HashSet<Pkg>();
        for (ClassNode cls : renamedClasses) {
            if (outer.containsKey(cls)) continue; // inner ones are in the order of the code
            Pkg pkg = packages.get(NodeIds.ofPackage(cls.getClassInfo().getPackage()));
            if (pkg != null) resort.add(pkg);
        }
        for (Pkg pkg : resort) {
            var sorted = new ArrayList<>(pkg.classes);
            sorted.sort(CLASSES_BY_NAME);
            pkg.classes = List.copyOf(sorted);
        }
    }

    private final Pkg root = new Pkg("", "");
    private final Map<String, Pkg> packages = new HashMap<>();
    private final Map<String, ClassNode> classes = new HashMap<>();
    private final Map<ClassNode, List<ClassNode>> visibleInner = new HashMap<>();
    private final Map<ClassNode, Members> members = new HashMap<>();

    /** The class each inner class hangs from in the tree. */
    private final Map<ClassNode, ClassNode> outer = new HashMap<>();

    private final int topLevelCount;
    private final List<ClassNode> topLevel;

    PackageTree(List<ClassNode> topLevel) {
        this.topLevel = List.copyOf(topLevel);
        packages.put(NodeIds.ofPackage(""), root);
        for (ClassNode cls : topLevel) {
            packageOf(cls.getClassInfo().getPackage()).classes.add(cls);
            register(cls);
        }
        packages.values().forEach(p -> p.classes.sort(CLASSES_BY_NAME));
        root.classes.sort(CLASSES_BY_NAME);
        topLevelCount = topLevel.size();
        countClasses(root);
    }

    private static int countClasses(Pkg pkg) {
        int total = pkg.classes.size();
        for (Pkg sub : pkg.subs.values()) total += countClasses(sub);
        pkg.total = total;
        return total;
    }

    int classCount() {
        return topLevelCount;
    }

    /** Every top-level class, in jadx's order. */
    List<ClassNode> topLevel() {
        return topLevel;
    }

    List<TreeNode> roots() {
        var out = new ArrayList<TreeNode>(root.subs.size() + 1);
        root.subs.values().forEach(sub -> out.add(compacted(sub)));
        if (!root.classes.isEmpty()) {
            out.add(defaultPackageNode());
        }
        return out;
    }

    List<TreeNode> children(String nodeId) {
        if (NodeIds.isPackage(nodeId)) {
            Pkg pkg = packages.get(nodeId);
            if (pkg == null) throw new UnknownNodeException(nodeId);
            // The default package node holds only its classes: the packages are the roots.
            if (pkg == root) return root.classes.stream().map(this::classNode).toList();
            return childrenOf(pkg);
        }
        int arrow = nodeId.indexOf("->");
        if (arrow >= 0) {
            clazz(nodeId.substring(0, arrow)); // a member of a known class has no children
            return List.of();
        }
        ClassNode cls = clazz(nodeId);
        var out = new ArrayList<TreeNode>();
        byLine(visibleInner(cls), this::firstLine).forEach(c -> out.add(classNode(c)));
        Members m = members(cls);
        for (int i = 0; i < m.fields.size(); i++) { // fields: no lines, jadx's order
            out.add(fieldNode(m.fields.get(i), m.fieldFlags[i], m.fieldNames[i]));
        }
        for (int i : m.methodOrder()) {
            out.add(methodNode(cls, m.methods.get(i), m.methodFlags[i], m.methodNames[i]));
        }
        return out;
    }

    private static TreeNode fieldNode(FieldNode fld, AccessInfo flags, String name) {
        return new TreeNode(
                Ids.of(fld),
                flags.isStatic() && flags.isFinal() ? NodeKind.CONSTANT : NodeKind.FIELD,
                name,
                false,
                null,
                null,
                Headers.type(fld.root(), fld.getType()),
                flags.isSynthetic() ? Boolean.TRUE : null);
    }

    private static TreeNode methodNode(
            ClassNode cls, MethodNode mth, AccessInfo flags, String alias) {
        var info = mth.getMethodInfo();
        String name =
                info.isConstructor()
                        ? displayName(cls)
                        : info.isClassInit() ? info.getName() : alias;
        boolean typed = !info.isConstructor() && !info.isClassInit();
        return new TreeNode(
                Ids.of(mth),
                NodeKind.METHOD,
                name,
                false,
                null,
                info.isClassInit()
                        ? null
                        : Headers.parameters(mth.root(), info.getArgumentsTypes()),
                typed ? Headers.type(mth.root(), info.getReturnType()) : null,
                flags.isSynthetic() || flags.isBridge() ? Boolean.TRUE : null);
    }

    /** Every class, inner ones too. */
    void forEachClass(java.util.function.Consumer<ClassNode> each) {
        classes.values().forEach(each);
    }

    /** The class with this id, inner ones included; null if the project has none. */
    ClassNode find(String classId) {
        return classes.get(classId);
    }

    ClassNode clazz(String classId) {
        ClassNode cls = classes.get(classId);
        if (cls == null) throw new UnknownNodeException(classId);
        return cls;
    }

    private void register(ClassNode cls) {
        classes.put(Ids.of(cls), cls);
        members.put(cls, new Members(cls));
        visibleInner.put(
                cls,
                cls.getInnerClasses().stream()
                        .filter(c -> !c.isAnonymous() && !c.isSynthetic())
                        .filter(c -> !c.contains(AFlag.DONT_GENERATE))
                        .toList()); // in the dex's order: children() sorts them by line
        cls.getInnerClasses()
                .forEach(inner -> {
                    outer.put(inner, cls);
                    register(inner);
                });
    }

    private Pkg packageOf(String fullName) {
        if (fullName.isEmpty()) return root;
        Pkg cur = root;
        for (String segment : fullName.split("\\.")) {
            String name = cur.fullName.isEmpty() ? segment : cur.fullName + "." + segment;
            cur = cur.subs.computeIfAbsent(segment, s -> new Pkg(name, s));
            packages.putIfAbsent(NodeIds.ofPackage(name), cur);
        }
        return cur;
    }

    private List<TreeNode> childrenOf(Pkg pkg) {
        var out = new ArrayList<TreeNode>(pkg.subs.size() + pkg.classes.size());
        pkg.subs.values().forEach(sub -> out.add(compacted(sub)));
        pkg.classes.forEach(cls -> out.add(classNode(cls)));
        return out;
    }

    private static TreeNode compacted(Pkg pkg) {
        var name = new StringBuilder(pkg.segment);
        Pkg cur = pkg;
        while (cur.classes.isEmpty() && cur.subs.size() == 1) {
            cur = cur.subs.firstEntry().getValue();
            name.append('.').append(cur.segment);
        }
        return new TreeNode(
                NodeIds.ofPackage(cur.fullName),
                NodeKind.PACKAGE,
                name.toString(),
                true,
                cur.total);
    }

    /** The default package: its classes only, the packages being the roots. */
    private TreeNode defaultPackageNode() {
        return new TreeNode(NodeIds.ofPackage(""), NodeKind.PACKAGE, "", true, root.classes.size());
    }

    /** The package a compacted node stands for: the last of its single-child chain. */
    private static Pkg compactedEnd(Pkg pkg) {
        Pkg cur = pkg;
        while (cur.classes.isEmpty() && cur.subs.size() == 1)
            cur = cur.subs.firstEntry().getValue();
        return cur;
    }

    /**
     * The tree pruned to the classes whose name contains {@code query} (case-insensitive), with the
     * nodes that lead to them. The same nodes and order as {@code roots()} and {@code children()}:
     * the filtered tree is the tree, minus what does not match. At most {@code limit} matches are
     * kept; all of them are counted.
     *
     * @param checkCancelled called now and then; throws to stop
     */
    TreeFilterResult filter(String query, int limit, Runnable checkCancelled) {
        var f = new Filter(query, limit, checkCancelled);
        var out = new ArrayList<FilterNode>();
        for (Pkg sub : root.subs.values()) f.pkg(sub, out);
        var defaults = f.classes(root.classes);
        if (!defaults.isEmpty()) {
            out.add(new FilterNode(defaultPackageNode(), null, defaults));
        }
        return new TreeFilterResult(out, f.matches, f.matches > limit);
    }

    /** One walk of {@link #filter}. */
    private final class Filter {
        private final String needle;

        /** The needle with its look-alikes folded, for the names that have some (S2-21). */
        private final String folded;

        private final boolean qualified;
        private final int limit;
        private final Runnable checkCancelled;
        int matches;
        private int visited;

        Filter(String query, int limit, Runnable checkCancelled) {
            String typed = query.replace('$', '.');
            this.needle = LookAlikes.lower(typed);
            this.folded = LookAlikes.lower(LookAlikes.fold(typed));
            this.qualified = needle.indexOf('.') >= 0;
            this.limit = limit;
            this.checkCancelled = checkCancelled;
        }

        void pkg(Pkg pkg, List<FilterNode> out) {
            Pkg cur = compactedEnd(pkg);
            var kids = new ArrayList<FilterNode>();
            for (Pkg sub : cur.subs.values()) pkg(sub, kids);
            kids.addAll(classes(cur.classes));
            if (!kids.isEmpty()) out.add(new FilterNode(compacted(pkg), null, kids));
        }

        List<FilterNode> classes(List<ClassNode> list) {
            var out = new ArrayList<FilterNode>();
            for (ClassNode cls : list) {
                FilterNode n = cls(cls);
                if (n != null) out.add(n);
            }
            return out;
        }

        private FilterNode cls(ClassNode cls) {
            if ((visited++ & 1023) == 0) checkCancelled.run(); // the first, then every 1024
            Range match = match(cls);
            if (match != null && ++matches > limit) match = null; // counted, not kept
            List<FilterNode> kids =
                    byLine(classes(visibleInner(cls)), k -> firstLine(clazz(k.node().id())));
            return match == null && kids.isEmpty()
                    ? null
                    : new FilterNode(classNode(cls), match, kids);
        }

        /** Where the needle is in the name as written, or else as it looks; -1 if nowhere. */
        private int find(String name) {
            int at = LookAlikes.lower(name).indexOf(needle);
            if (at >= 0) return at;
            String look = LookAlikes.fold(name);
            return look == name ? -1 : LookAlikes.lower(look).indexOf(folded);
        }

        private Range match(ClassNode cls) {
            String name = displayName(cls);
            if (!qualified) {
                int at = find(name);
                return at < 0 ? null : new Range(at, at + needle.length());
            }
            // Inner classes use dots too: com.a.Outer.Inner. The name is its last part.
            String full = shownFullName(cls);
            int at = find(full);
            if (at < 0) return null;
            int nameStart = full.length() - name.length();
            int start = Math.max(at, nameStart) - nameStart;
            int end = Math.max(at + needle.length(), nameStart) - nameStart;
            return new Range(start, Math.max(start, end));
        }
    }

    TreeNode classNode(ClassNode cls) {
        boolean members = !members(cls).isEmpty();
        return new TreeNode(
                Ids.of(cls),
                kindOf(cls),
                displayName(cls),
                members || !visibleInner(cls).isEmpty());
    }

    private List<ClassNode> visibleInner(ClassNode cls) {
        return visibleInner.getOrDefault(cls, List.of());
    }

    /**
     * The full name as the tree shows it: the raw package (as the package nodes show it, even when
     * jadx renames it) and the display names of the class and the classes it hangs from.
     */
    private String shownFullName(ClassNode cls) {
        var name = new StringBuilder(displayName(cls));
        for (ClassNode o = outer.get(cls); o != null; o = outer.get(o)) {
            name.insert(0, '.').insert(0, displayName(o));
        }
        String pkg = cls.getClassInfo().getPackage(); // inner classes share it
        return pkg.isEmpty() ? name.toString() : pkg + "." + name;
    }

    private static String displayName(ClassNode cls) {
        return cls.getClassInfo().getAliasShortName();
    }

    static String kindOf(ClassNode cls) {
        AccessInfo access = cls.getAccessFlags();
        if (access.isAnnotation()) return NodeKind.ANNOTATION;
        if (access.isInterface()) return NodeKind.INTERFACE;
        if (access.isEnum()) return NodeKind.ENUM;
        ArgType sup = cls.getSuperClass();
        if (sup != null && sup.isObject() && "java.lang.Record".equals(sup.getObject())) {
            return NodeKind.RECORD;
        }
        return NodeKind.CLASS;
    }
}
