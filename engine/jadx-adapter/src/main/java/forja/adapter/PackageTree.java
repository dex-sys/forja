package forja.adapter;

import forja.protocol.FilterNode;
import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import forja.protocol.Range;
import forja.protocol.TreeFilterResult;
import forja.protocol.TreeNode;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.info.AccessInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * Packages and classes by level, built once after loading.
 *
 * <ul>
 *   <li>Packages are compacted: a package without classes and with a single subpackage merges with
 *       it ({@code com} + {@code example} shows as {@code com.example}), as in IDEs.
 *   <li>Classes in the default package are grouped under one node with an empty name, last among
 *       the roots: obfuscators leave thousands there ({@code a}, {@code a0}…).
 *   <li>Inner classes hang from their class. Anonymous and synthetic ones are left out (they are
 *       inlined in their parent's code), but they still have an id for {@code class/code}. Which
 *       ones are visible is decided once, right after loading: decompiling changes jadx's flags,
 *       and the tree must not change under the user's feet.
 *   <li>Structure and ids use raw names; renames (Sprint 3) will only change display names.
 * </ul>
 *
 * <p>Immutable after construction, so it is safe to read from any thread.
 */
final class PackageTree {

    private static final Comparator<String> BY_NAME =
            String.CASE_INSENSITIVE_ORDER.thenComparing(Comparator.naturalOrder());
    private static final Comparator<ClassNode> CLASSES_BY_NAME =
            Comparator.comparing(PackageTree::displayName, BY_NAME);

    private static final class Pkg {
        final String fullName; // raw, dotted; "" for the root
        final String segment;
        final TreeMap<String, Pkg> subs = new TreeMap<>(BY_NAME);
        final List<ClassNode> classes = new ArrayList<>();
        int total; // top-level classes here and below

        Pkg(String fullName, String segment) {
            this.fullName = fullName;
            this.segment = segment;
        }
    }

    private final Pkg root = new Pkg("", "");
    private final Map<String, Pkg> packages = new HashMap<>();
    private final Map<String, ClassNode> classes = new HashMap<>();
    private final Map<ClassNode, List<ClassNode>> visibleInner = new HashMap<>();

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
        return visibleInner(clazz(nodeId)).stream().map(this::classNode).toList();
    }

    ClassNode clazz(String classId) {
        ClassNode cls = classes.get(classId);
        if (cls == null) throw new UnknownNodeException(classId);
        return cls;
    }

    private void register(ClassNode cls) {
        classes.put(Ids.of(cls), cls);
        visibleInner.put(
                cls,
                cls.getInnerClasses().stream()
                        .filter(c -> !c.isAnonymous() && !c.isSynthetic())
                        .filter(c -> !c.contains(AFlag.DONT_GENERATE))
                        .sorted(CLASSES_BY_NAME)
                        .toList());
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
        private final boolean qualified;
        private final int limit;
        private final Runnable checkCancelled;
        int matches;
        private int visited;

        Filter(String query, int limit, Runnable checkCancelled) {
            this.needle = query.replace('$', '.').toLowerCase(Locale.ROOT);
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
            List<FilterNode> kids = classes(visibleInner(cls));
            return match == null && kids.isEmpty()
                    ? null
                    : new FilterNode(classNode(cls), match, kids);
        }

        private Range match(ClassNode cls) {
            String name = displayName(cls);
            if (!qualified) {
                int at = name.toLowerCase(Locale.ROOT).indexOf(needle);
                return at < 0 ? null : new Range(at, at + needle.length());
            }
            // Inner classes use dots too: com.a.Outer.Inner. The name is its last part.
            String full = shownFullName(cls);
            int at = full.toLowerCase(Locale.ROOT).indexOf(needle);
            if (at < 0) return null;
            int nameStart = full.length() - name.length();
            int start = Math.max(at, nameStart) - nameStart;
            int end = Math.max(at + needle.length(), nameStart) - nameStart;
            return new Range(start, Math.max(start, end));
        }
    }

    TreeNode classNode(ClassNode cls) {
        return new TreeNode(
                Ids.of(cls), kindOf(cls), displayName(cls), !visibleInner(cls).isEmpty());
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
