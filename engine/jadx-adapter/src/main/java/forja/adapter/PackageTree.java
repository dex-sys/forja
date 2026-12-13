package forja.adapter;

import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import forja.protocol.TreeNode;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.info.AccessInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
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

        Pkg(String fullName, String segment) {
            this.fullName = fullName;
            this.segment = segment;
        }
    }

    private final Pkg root = new Pkg("", "");
    private final Map<String, Pkg> packages = new HashMap<>();
    private final Map<String, ClassNode> classes = new HashMap<>();
    private final Map<ClassNode, List<ClassNode>> visibleInner = new HashMap<>();
    private final int topLevelCount;

    PackageTree(List<ClassNode> topLevel) {
        packages.put(NodeIds.ofPackage(""), root);
        for (ClassNode cls : topLevel) {
            packageOf(cls.getClassInfo().getPackage()).classes.add(cls);
            register(cls);
        }
        packages.values().forEach(p -> p.classes.sort(CLASSES_BY_NAME));
        root.classes.sort(CLASSES_BY_NAME);
        topLevelCount = topLevel.size();
    }

    int classCount() {
        return topLevelCount;
    }

    List<TreeNode> roots() {
        var out = new ArrayList<TreeNode>(root.subs.size() + 1);
        root.subs.values().forEach(sub -> out.add(compacted(sub)));
        if (!root.classes.isEmpty()) {
            out.add(new TreeNode(NodeIds.ofPackage(""), NodeKind.PACKAGE, "", true));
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
        cls.getInnerClasses().forEach(this::register);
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
                NodeIds.ofPackage(cur.fullName), NodeKind.PACKAGE, name.toString(), true);
    }

    private TreeNode classNode(ClassNode cls) {
        return new TreeNode(
                Ids.of(cls), kindOf(cls), displayName(cls), !visibleInner(cls).isEmpty());
    }

    private List<ClassNode> visibleInner(ClassNode cls) {
        return visibleInner.getOrDefault(cls, List.of());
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
