package forja.adapter;

import forja.protocol.NodeIds;
import forja.protocol.RenameCheck;
import forja.protocol.RenameEntry;
import forja.protocol.RenameRefusal;
import forja.protocol.RenameRefused;
import jadx.core.deobf.NameMapper;
import jadx.core.dex.attributes.AType;
import jadx.core.dex.attributes.nodes.MethodOverrideAttr;
import jadx.core.dex.info.FieldInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.IMethodDetails;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.PackageNode;
import jadx.core.dex.nodes.RootNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.function.UnaryOperator;
import java.util.stream.Stream;
import org.jetbrains.annotations.Nullable;

/**
 * The names the user gives (S3-01): what may be renamed and to what, and which classes show it. It
 * changes jadx's aliases only; ids and raw names stay.
 *
 * <p>Not thread-safe: {@link JadxProject} calls it one rename at a time, and the methods that
 * change names with nothing decompiling.
 */
final class Renames {

    /** The methods of {@code java.lang.Object} a class can override. */
    private static final Set<String> OF_OBJECT =
            Set.of(
                    "toString()Ljava/lang/String;",
                    "hashCode()I",
                    "equals(Ljava/lang/Object;)Z",
                    "clone()Ljava/lang/Object;",
                    "finalize()V");

    private static final int MAX_TYPE_DEPTH = Headers.MAX_DEPTH + 1;

    /** Words Java takes as names of members and variables, but not of classes. */
    private static final Set<String> NOT_CLASS_NAMES =
            Set.of("var", "yield", "record", "sealed", "permits");

    /**
     * @param name what the symbol is called now
     * @param changed the top-level classes that show what changed; those {@link #written} may be
     *     missing
     * @param family the ids of the other methods renamed with it
     * @param classes the classes renamed
     * @param members the methods and fields renamed
     * @param notDone what {@code renames/set} could not do
     * @param written the old names of what jadx may write where no list of uses says: see {@link
     *     #written}
     */
    record Outcome(
            String name,
            @Nullable RenameRefusal refused,
            Set<ClassNode> changed,
            List<String> family,
            Set<ClassNode> classes,
            Set<Object> members,
            List<RenameRefused> notDone,
            Set<String> written) {

        static Outcome nothing(String name, @Nullable RenameRefusal refused) {
            return new Outcome(
                    name, refused, Set.of(), List.of(), Set.of(), Set.of(), List.of(), Set.of());
        }

        Outcome withChanged(Set<ClassNode> more) {
            return new Outcome(name, refused, more, family, classes, members, notDone, written);
        }

        /** The classes whose members' names changed. */
        Set<ClassNode> membersOf() {
            var out = new HashSet<ClassNode>();
            for (Object m : members) {
                out.add(
                        m instanceof MethodNode mth
                                ? mth.getParentClass()
                                : ((FieldNode) m).getParentClass());
            }
            return out;
        }
    }

    /**
     * Of the nodes the user renamed that jadx may write where no list of uses says (see {@link
     * #written}): what they were called, and what they are now.
     */
    record Words(Set<String> before, Set<String> now) {
        static final Words NONE = new Words(Set.of(), Set.of());
    }

    Words words() {
        if (before.isEmpty()) return Words.NONE;
        var was = new HashSet<String>();
        var is = new HashSet<String>();
        var constants = Usages.globalConstants(root);
        before.forEach((node, name) -> {
            if (!isWritten(node, constants)) return;
            was.add(name);
            is.add(alias(node));
        });
        return new Words(Set.copyOf(was), Set.copyOf(is));
    }

    /** The top-level class that shows a variable and its method, or why it cannot be renamed. */
    record Variable(ClassNode top, MethodNode mth, @Nullable RenameRefusal refused) {
        static Variable unknown() {
            return new Variable(null, null, new RenameRefusal(RenameRefusal.UNKNOWN, null));
        }
    }

    /** A class, field or method, or why the id is not one that can be renamed. */
    private record Target(@Nullable Object node, @Nullable RenameRefusal refused) {
        static Target refused(String reason, @Nullable String detail) {
            return new Target(null, new RenameRefusal(reason, detail));
        }
    }

    private final RootNode root;
    private final PackageTree tree;
    private final UseLists uses;
    private final UserNames names;
    private final Function<ClassNode, @Nullable ClassNode> listed;

    /** The classes jadx writes inside each top-level one, and the other way around. */
    private final Map<ClassNode, List<ClassNode>> inlined = new HashMap<>();

    private final Map<ClassNode, List<ClassNode>> hosts = new HashMap<>();

    /** Top-level classes by the full name jadx writes, and the packages' full names. */
    private final Map<String, Set<ClassNode>> byName = new HashMap<>();

    private final Set<String> packages = new HashSet<>();

    /** What each renamed node was called before the user: class, method or field. */
    private final Map<Object, String> before = new HashMap<>();

    /** To be made before anything is decompiled. */
    Renames(
            RootNode root,
            PackageTree tree,
            UseLists uses,
            UserNames names,
            Function<ClassNode, @Nullable ClassNode> listed) {
        this.root = root;
        this.tree = tree;
        this.uses = uses;
        this.names = names;
        this.listed = listed;
        for (ClassNode top : tree.topLevel()) {
            byName.computeIfAbsent(fullName(top), k -> new HashSet<>()).add(top);
            var inside = new HashSet<ClassNode>();
            top.getInnerAndInlinedClassesRecursive(inside);
            for (ClassNode cls : inside) {
                if (cls.getTopParentClass() == top) continue;
                inlined.computeIfAbsent(top, k -> new ArrayList<>()).add(cls);
                hosts.computeIfAbsent(cls, k -> new ArrayList<>()).add(top);
            }
        }
        for (PackageNode pkg : root.getPackages()) {
            String full = pkg.getAliasPkgInfo().getFullName();
            while (!full.isEmpty() && packages.add(full)) {
                full = full.substring(0, Math.max(0, full.lastIndexOf('.')));
            }
        }
    }

    /** Unloads the classes jadx processed apart from the ones it writes them in. */
    void unloadInlined(Collection<ClassNode> tops, LoadMarks marks) {
        for (ClassNode top : tops) {
            for (ClassNode cls : inlined.getOrDefault(top, List.of())) marks.unload(cls);
        }
    }

    // --- Classes, methods and fields -------------------------------------------------------------

    /** Renames one node, or with a null name gives it back the name it had. */
    Outcome rename(String nodeId, @Nullable String name) {
        Target target = target(nodeId);
        if (target.refused() != null) return Outcome.nothing("", target.refused());
        Object node = target.node();
        String current = alias(node);
        if (name != null) {
            RenameRefusal wrong = wrongName(name, node instanceof ClassNode);
            if (wrong != null) return Outcome.nothing(current, wrong);
        }
        Map<Object, String> changes = new LinkedHashMap<>();
        for (Object member : family(node)) {
            String wanted = name != null ? name : before.get(member);
            if (wanted != null && !wanted.equals(alias(member))) changes.put(member, wanted);
        }
        if (changes.isEmpty()) return Outcome.nothing(current, null);
        for (var change : changes.entrySet()) {
            String holder = holder(change.getKey(), change.getValue(), changes.keySet());
            if (holder != null) {
                return Outcome.nothing(current, new RenameRefusal(RenameRefusal.TAKEN, holder));
            }
        }
        Set<String> written = written(changes.keySet());
        changes.forEach(this::setName);
        var classes = new LinkedHashSet<ClassNode>();
        var members = new LinkedHashSet<>();
        for (Object changed : changes.keySet()) {
            if (changed instanceof ClassNode cls) classes.add(cls);
            else members.add(changed);
        }
        var family = new ArrayList<String>();
        for (Object member : family(node)) if (member != node) family.add(id(member));
        family.sort(null);
        return new Outcome(
                alias(node),
                null,
                showing(changes.keySet()),
                family,
                classes,
                members,
                List.of(),
                written);
    }

    /** Replaces all the user's names. */
    Outcome set(List<RenameEntry> entries) {
        var classes = new LinkedHashSet<ClassNode>();
        var members = new LinkedHashSet<>();
        for (Object node : List.copyOf(before.keySet())) {
            setName(node, before.get(node));
            if (node instanceof ClassNode cls) classes.add(cls);
            else members.add(node);
        }
        names.variables.clear();

        var notDone = new ArrayList<RenameRefused>();
        // The entry that named each node; a later one of the same family takes its place.
        var applied = new LinkedHashMap<Object, RenameEntry>();
        var variableNames = new HashSet<String>(); // method id and name
        var tops = new LinkedHashSet<ClassNode>();
        for (RenameEntry entry : entries) {
            String name = entry.name() == null ? "" : entry.name();
            if (VarIds.isVarId(entry.node())) {
                Variable var = variable(entry.node(), name);
                RenameRefusal refused = var.refused();
                if (refused == null) {
                    String method = entry.node().substring(0, entry.node().lastIndexOf('#'));
                    if (variableNames.add(method + "#" + name)) {
                        setVariable(entry.node(), name);
                        tops.add(var.top());
                    } else refused = new RenameRefusal(RenameRefusal.TAKEN, null);
                }
                if (refused != null) {
                    notDone.add(new RenameRefused(entry.node(), refused.reason()));
                }
                continue;
            }
            Target target = target(entry.node());
            RenameRefusal refused =
                    target.refused() != null
                            ? target.refused()
                            : wrongName(name, target.node() instanceof ClassNode);
            if (refused != null) {
                notDone.add(new RenameRefused(entry.node(), refused.reason()));
                continue;
            }
            for (Object member : family(target.node())) {
                if (!name.equals(alias(member))) setName(member, name);
                applied.remove(member);
                applied.put(member, entry);
                if (member instanceof ClassNode cls) classes.add(cls);
                else members.add(member);
            }
        }
        takeBackClashes(applied, notDone);
        var changed = new LinkedHashSet<Object>(classes);
        changed.addAll(members);
        tops.addAll(showing(changed));
        return new Outcome("", null, tops, List.of(), classes, members, notDone, Set.of());
    }

    /**
     * Whether each of these names could be given, leaving aside who has it already, and what it
     * would rename. Changes nothing.
     */
    List<RenameCheck> check(List<RenameEntry> entries, Runnable checkCancelled) {
        var out = new ArrayList<RenameCheck>();
        for (RenameEntry entry : entries) {
            checkCancelled.run();
            out.add(check(entry.node(), entry.name() == null ? "" : entry.name()));
        }
        return out;
    }

    private RenameCheck check(String nodeId, String name) {
        if (VarIds.isVarId(nodeId)) {
            Variable var = variable(nodeId, name);
            if (var.refused() != null) return checked(nodeId, var.refused());
            VarIds.Key key = VarIds.parse(nodeId).key();
            // jadx-gui's id of a parameter may be that of its variable.
            String id =
                    key.arg() < 0 || var.mth().getCodeReader() == null
                            ? VarIds.of(var.mth(), key.reg(), key.ssa())
                            : nodeId;
            return id == null
                    ? checked(nodeId, new RenameRefusal(RenameRefusal.NOT_RENAMABLE, null))
                    : new RenameCheck(id, List.of(), null);
        }
        Target target = target(nodeId);
        RenameRefusal refused =
                target.refused() != null
                        ? target.refused()
                        : wrongName(name, target.node() instanceof ClassNode);
        if (refused != null) return checked(nodeId, refused);
        var family = new ArrayList<String>();
        for (Object member : family(target.node())) {
            if (member != target.node()) family.add(id(member));
        }
        family.sort(null);
        return new RenameCheck(nodeId, family, null);
    }

    private static RenameCheck checked(String nodeId, RenameRefusal refused) {
        return new RenameCheck(nodeId, List.of(), refused.reason());
    }

    /**
     * Checked once all are applied, so that two names may be swapped: what clashes goes back, the
     * later entry first, and whatever had taken the name it goes back to is checked again.
     */
    private void takeBackClashes(Map<Object, RenameEntry> applied, List<RenameRefused> notDone) {
        var byNewName = new HashMap<String, List<Object>>();
        applied.forEach((node, entry) ->
                byNewName.computeIfAbsent(entry.name(), k -> new ArrayList<>()).add(node));
        var check = new ArrayDeque<Object>();
        applied.keySet().forEach(check::addFirst);
        while (!check.isEmpty()) {
            Object node = check.removeFirst();
            RenameEntry entry = applied.get(node);
            if (entry == null || holder(node, alias(node), family(node)) == null) continue;
            notDone.add(new RenameRefused(entry.node(), RenameRefusal.TAKEN));
            for (Object member : family(node)) {
                if (applied.remove(member) == null) continue;
                String old = before.get(member);
                if (old == null) continue;
                setName(member, old);
                check.addAll(byNewName.getOrDefault(old, List.of()));
            }
        }
    }

    private Target target(@Nullable String nodeId) {
        if (nodeId == null || nodeId.isEmpty()) return Target.refused(RenameRefusal.UNKNOWN, null);
        if (NodeIds.isPackage(nodeId)
                || NodeIds.isResource(nodeId)
                || nodeId.startsWith(NodeIds.LOCAL_PREFIX)) {
            return Target.refused(RenameRefusal.NOT_RENAMABLE, null);
        }
        int arrow = nodeId.indexOf("->");
        String classId = arrow < 0 ? nodeId : nodeId.substring(0, arrow);
        ClassNode cls = tree.find(classId);
        boolean shown = cls != null;
        if (cls == null && classId.length() > 2 && NodeIds.isClass(classId)) {
            cls = root.resolveRawClass(TraceCode.name(classId));
        }
        if (cls == null || listed.apply(cls) == null) {
            return Target.refused(RenameRefusal.UNKNOWN, null);
        }
        if (arrow < 0) {
            // A class the tree leaves out has no name in the code.
            return shown
                    ? new Target(cls, null)
                    : Target.refused(RenameRefusal.NOT_RENAMABLE, null);
        }
        String member = nodeId.substring(arrow + 2);
        if (member.indexOf('(') < 0) {
            FieldNode fld = cls.searchFieldByShortId(member);
            return fld == null
                    ? Target.refused(RenameRefusal.UNKNOWN, null)
                    : new Target(fld, null);
        }
        MethodNode mth = cls.searchMethodByShortId(member);
        if (mth == null) return Target.refused(RenameRefusal.UNKNOWN, null);
        var info = mth.getMethodInfo();
        if (info.isConstructor() || info.isClassInit()) {
            return Target.refused(RenameRefusal.CONSTRUCTOR, null);
        }
        String outside = outside(mth);
        return outside == null
                ? new Target(mth, null)
                : Target.refused(RenameRefusal.OUTSIDE_THE_APK, outside);
    }

    /** A class that is not in the APK and declares a method of the family; null if none. */
    private static @Nullable String outside(MethodNode mth) {
        for (Object member : family(mth)) {
            var method = (MethodNode) member;
            // jadx does not count Object among the classes a method overrides.
            var flags = method.getAccessFlags();
            if (!flags.isStatic()
                    && !flags.isPrivate()
                    && OF_OBJECT.contains(method.getMethodInfo().getShortId())) {
                return Object.class.getName();
            }
            MethodOverrideAttr attr = ((MethodNode) member).get(AType.METHOD_OVERRIDE);
            if (attr == null) continue;
            for (IMethodDetails base : attr.getBaseMethods()) {
                if (!(base instanceof MethodNode)) {
                    return base.getMethodInfo().getDeclClass().getFullName();
                }
            }
        }
        return null;
    }

    /** A method with those it overrides and those that override it; any other node alone. */
    private static Collection<?> family(Object node) {
        if (!(node instanceof MethodNode mth)) return List.of(node);
        MethodOverrideAttr attr = mth.get(AType.METHOD_OVERRIDE);
        if (attr == null) return List.of(mth);
        var out = new LinkedHashSet<MethodNode>();
        out.add(mth);
        out.addAll(attr.getRelatedMthNodes());
        return out;
    }

    private static @Nullable RenameRefusal wrongName(String name, boolean ofClass) {
        boolean identifier =
                !name.isEmpty()
                        && name.length() <= RenameRefusal.MAX_NAME
                        && Character.isJavaIdentifierStart(name.codePointAt(0))
                        && name.codePoints()
                                .allMatch(c ->
                                        Character.isJavaIdentifierPart(c)
                                                && !Character.isIdentifierIgnorable(c))
                        // What Forja would rename for being unreadable is not taken either (S2-21).
                        && OddNamesPass.keeps(name);
        if (!identifier) return new RenameRefusal(RenameRefusal.NOT_AN_IDENTIFIER, null);
        if (NameMapper.isReserved(name)
                || name.equals("_")
                || (ofClass && NOT_CLASS_NAMES.contains(name))) {
            return new RenameRefusal(RenameRefusal.RESERVED_WORD, null);
        }
        return null;
    }

    /** Who already has {@code name} where {@code node} is; null if it is free. */
    private @Nullable String holder(Object node, String name, Collection<?> renamed) {
        return switch (node) {
            case FieldNode fld -> {
                for (FieldNode other : fld.getParentClass().getFields()) {
                    if (other != fld && other.getAlias().equals(name)) yield Ids.of(other);
                }
                yield null;
            }
            case MethodNode mth -> {
                var args = mth.getMethodInfo().getArgumentsTypes();
                for (MethodNode other : mth.getParentClass().getMethods()) {
                    if (!renamed.contains(other)
                            && other.getAlias().equals(name)
                            && other.getMethodInfo().getArgumentsTypes().equals(args)) {
                        yield Ids.of(other);
                    }
                }
                yield null;
            }
            case ClassNode cls -> classHolder(cls, name);
            default -> throw new IllegalStateException(node.toString());
        };
    }

    private @Nullable String classHolder(ClassNode cls, String name) {
        if (!cls.getClassInfo().isInner()) {
            String pkg = cls.getClassInfo().getAliasPkg();
            String full = pkg.isEmpty() ? name : pkg + "." + name;
            for (ClassNode other : byName.getOrDefault(full, Set.of())) {
                if (other != cls) return Ids.of(other);
            }
            if (packages.contains(full)) return NodeIds.ofPackage(full);
        } else {
            for (ClassNode other : cls.getParentClass().getInnerClasses()) {
                if (other != cls && shortName(other).equals(name)) return Ids.of(other);
            }
        }
        // Java does not allow a class inside another of its name, however deep.
        for (ClassNode o = cls; o.getClassInfo().isInner(); ) {
            o = o.getParentClass();
            if (shortName(o).equals(name)) return Ids.of(o);
        }
        return innerNamed(cls, name);
    }

    private static @Nullable String innerNamed(ClassNode cls, String name) {
        for (ClassNode inner : cls.getInnerClasses()) {
            if (shortName(inner).equals(name)) return Ids.of(inner);
            String deeper = innerNamed(inner, name);
            if (deeper != null) return deeper;
        }
        return null;
    }

    private void setName(Object node, String name) {
        String old = alias(node);
        before.putIfAbsent(node, old);
        boolean back = name.equals(before.get(node));
        if (back) before.remove(node);
        switch (node) {
            case ClassNode cls -> {
                byName.getOrDefault(fullName(cls), new HashSet<>()).remove(cls);
                cls.rename(name);
                if (!cls.getClassInfo().isInner()) {
                    byName.computeIfAbsent(fullName(cls), k -> new HashSet<>()).add(cls);
                }
            }
            case FieldNode fld -> {
                fld.getFieldInfo().setAlias(name);
                if (back) names.fields.remove(fld.getFieldInfo());
                else names.fields.put(fld.getFieldInfo(), name);
            }
            case MethodNode mth -> {
                // One by one: MethodNode.rename would change the whole family.
                mth.getMethodInfo().setAlias(name);
                if (back) names.methods.remove(mth.getMethodInfo());
                else names.methods.put(mth.getMethodInfo(), name);
            }
            default -> throw new IllegalStateException(node.toString());
        }
    }

    private static String alias(Object node) {
        return switch (node) {
            case ClassNode cls -> shortName(cls);
            case FieldNode fld -> fld.getAlias();
            case MethodNode mth -> mth.getAlias();
            default -> throw new IllegalStateException(node.toString());
        };
    }

    private static String id(Object node) {
        return switch (node) {
            case ClassNode cls -> Ids.of(cls);
            case FieldNode fld -> Ids.of(fld);
            case MethodNode mth -> Ids.of(mth);
            default -> throw new IllegalStateException(node.toString());
        };
    }

    private static String shortName(ClassNode cls) {
        return cls.getClassInfo().getAliasShortName();
    }

    private static String fullName(ClassNode cls) {
        String pkg = cls.getClassInfo().getAliasPkg();
        return pkg.isEmpty() ? shortName(cls) : pkg + "." + shortName(cls);
    }

    /**
     * The names these nodes have now, of those jadx writes wherever their value appears: a global
     * constant, and a class that holds one ({@code Config.LIMIT}). Its lists of uses never have
     * those places (see {@link Usages}), so only the code itself says where they are.
     */
    private Set<String> written(Collection<?> nodes) {
        var out = new HashSet<String>();
        var constants = Usages.globalConstants(root);
        for (Object node : nodes) if (isWritten(node, constants)) out.add(alias(node));
        return out;
    }

    private static boolean isWritten(Object node, Set<FieldInfo> constants) {
        return switch (node) {
            case FieldNode fld -> constants.contains(fld.getFieldInfo());
            case ClassNode cls -> Usages.holdsConstant(cls, constants);
            default -> false;
        };
    }

    // --- Which classes show a name ---------------------------------------------------------------

    /**
     * The top-level classes whose code may show the names of these nodes: their own, and those of
     * whatever uses them, as jadx found it when it opened the APK and as it says now.
     */
    private Set<ClassNode> showing(Collection<?> nodes) {
        var classes = new LinkedHashSet<ClassNode>();
        var methods = new ArrayDeque<MethodNode>();
        var named = nodes.stream().filter(ClassNode.class::isInstance).map(ClassNode.class::cast);
        classUsers(named.toList(), classes, methods);
        for (Object node : nodes) {
            switch (node) {
                case ClassNode cls -> {}
                case FieldNode fld -> {
                    classes.add(fld.getParentClass());
                    methods.addAll(uses.of(fld));
                    methods.addAll(fld.getUseIn());
                }
                case MethodNode mth -> {
                    classes.add(mth.getParentClass());
                    methods.addAll(uses.of(mth));
                    methods.addAll(mth.getUseIn());
                }
                default -> throw new IllegalStateException(node.toString());
            }
        }
        for (MethodNode mth : uses.withCallers(methods)) classes.add(mth.getParentClass());
        var tops = new LinkedHashSet<ClassNode>();
        for (ClassNode cls : classes) {
            ClassNode top = cls.getTopParentClass();
            if (tree.find(Ids.of(top)) != null) tops.add(top);
            tops.addAll(hosts.getOrDefault(cls, List.of()));
            tops.addAll(hosts.getOrDefault(top, List.of()));
        }
        return tops;
    }

    /** A class's name is also written in its inner classes', and where its type is inferred. */
    private void classUsers(
            List<ClassNode> named, Set<ClassNode> classes, ArrayDeque<MethodNode> methods) {
        if (named.isEmpty()) return;
        var renamed = new HashSet<ClassNode>();
        for (ClassNode cls : named) {
            cls.getInnerAndInlinedClassesRecursive(renamed);
            renamed.add(cls);
        }
        var types = new HashSet<String>();
        for (ClassNode c : renamed) {
            classes.add(c);
            classes.addAll(uses.of(c));
            classes.addAll(c.getUseIn());
            methods.addAll(uses.methodsUsing(c));
            methods.addAll(c.getUseInMth());
            types.add(c.getClassInfo().getType().getObject());
        }
        // A class that calls a method or reads a field of that type writes its name without
        // naming it anywhere in the bytecode. jadx's nodes have the generic types of the
        // signatures; MethodInfo and FieldInfo only the raw ones.
        for (ClassNode other : root.getClasses(true)) {
            for (FieldNode fld : other.getFields()) {
                if (!mentions(fld.getType(), types)) continue;
                classes.add(other);
                methods.addAll(uses.of(fld));
            }
            for (MethodNode mth : other.getMethods()) {
                if (overridesOneOf(mth, types)) classes.add(other);
                if (!mentions(mth.getReturnType(), types)
                        && mth.getArgTypes().stream().noneMatch(t -> mentions(t, types))) {
                    continue;
                }
                classes.add(other);
                methods.addAll(uses.of(mth));
            }
        }
    }

    /** jadx writes the class of the method overridden, however far up: {@code @Override // p.A}. */
    private static boolean overridesOneOf(MethodNode mth, Set<String> types) {
        MethodOverrideAttr attr = mth.get(AType.METHOD_OVERRIDE);
        if (attr == null) return false;
        return Stream.concat(attr.getOverrideList().stream(), attr.getBaseMethods().stream())
                .anyMatch(m ->
                        types.contains(m.getMethodInfo().getDeclClass().getType().getObject()));
    }

    private static boolean mentions(ArgType type, Set<String> names) {
        return mentions(type, names, MAX_TYPE_DEPTH);
    }

    /**
     * Whether writing {@code type} may write one of these classes: itself, what it holds, its
     * generic arguments and bounds, and the generic class around it.
     *
     * @param depth how far to go: {@code T extends Comparable<T>} has no end, and the APK may nest
     *     as it likes
     */
    private static boolean mentions(@Nullable ArgType type, Set<String> names, int depth) {
        if (type == null || depth == 0) return false;
        int next = depth - 1;
        if (type.isArray()) return mentions(type.getArrayElement(), names, depth);
        if (type.isWildcard()) return mentions(type.getWildcardType(), names, next);
        if (type.isGenericType()) return anyMentions(type.getExtendTypes(), names, next);
        if (!type.isObject()) return false;
        return names.contains(type.getObject())
                || anyMentions(type.getGenericTypes(), names, next)
                || mentions(type.getOuterType(), names, next);
    }

    private static boolean anyMentions(
            @Nullable List<ArgType> types, Set<String> names, int depth) {
        if (types == null) return false;
        for (ArgType type : types) if (mentions(type, names, depth)) return true;
        return false;
    }

    /** How the symbol index's entries change. */
    UnaryOperator<SymbolIndex.Entry> entries(Outcome done) {
        var changed = new HashMap<String, Object>();
        for (Object member : done.members()) changed.put(id(member), member);
        var owners = new HashMap<String, String>(); // by class id: the full name they show
        var types = new HashSet<String>(); // those whose name, or that of one around, changed
        for (ClassNode cls : done.classes()) {
            changed.put(Ids.of(cls), cls);
            var inside = new HashSet<ClassNode>();
            cls.getInnerAndInlinedClassesRecursive(inside);
            inside.add(cls);
            for (ClassNode c : inside) {
                owners.put(Ids.of(c), c.getClassInfo().getAliasFullName());
                types.add(c.getClassInfo().getType().getObject());
            }
        }
        Map<String, String> details = types.isEmpty() ? Map.of() : details(types);
        return entry -> {
            String detail = details.get(entry.id());
            SymbolIndex.Entry e = detail == null ? entry : entry.withDetail(detail);
            Object node = changed.get(e.id());
            boolean isClass = e.id().indexOf("->") < 0;
            String owner = isClass ? null : owners.get(e.classId());
            if (node == null && owner == null) return e;
            String name = node == null ? e.name() : alias(node);
            String original =
                    node == null ? e.original() : SymbolIndex.renamed(name, rawName(node));
            return new SymbolIndex.Entry(
                    e.id(),
                    e.kind(),
                    name,
                    original,
                    e.detail(),
                    owner == null ? e.owner() : owner,
                    e.classId());
        };
    }

    /**
     * By id, what the members that write one of these classes in their signature show of it now.
     */
    private Map<String, String> details(Set<String> types) {
        var out = new HashMap<String, String>();
        for (ClassNode cls : root.getClasses(true)) {
            for (FieldNode fld : cls.getFields()) {
                if (mentions(fld.getType(), types)) {
                    out.put(Ids.of(fld), Headers.type(root, fld.getType()));
                }
            }
            for (MethodNode mth : cls.getMethods()) {
                List<ArgType> args = mth.getMethodInfo().getArgumentsTypes();
                if (anyMentions(args, types, MAX_TYPE_DEPTH)) {
                    out.put(Ids.of(mth), Headers.parameters(root, args));
                }
            }
        }
        return out;
    }

    private static String rawName(Object node) {
        return switch (node) {
            case ClassNode cls -> cls.getClassInfo().getShortName();
            case FieldNode fld -> fld.getName();
            case MethodNode mth -> mth.getName();
            default -> throw new IllegalStateException(node.toString());
        };
    }

    // --- Parameters and local variables ----------------------------------------------------------

    /** Whether a variable id is of a method of the APK, and the name one it can take. */
    Variable variable(String renameId, @Nullable String name) {
        VarIds.Parsed parsed = VarIds.parse(renameId);
        int arrow = parsed == null ? -1 : parsed.methodId().indexOf("->");
        if (arrow < 0) return Variable.unknown();
        String classId = parsed.methodId().substring(0, arrow);
        ClassNode cls = tree.find(classId);
        if (cls == null && classId.length() > 2 && NodeIds.isClass(classId)) {
            cls = root.resolveRawClass(TraceCode.name(classId));
        }
        ClassNode top = cls == null ? null : listed.apply(cls);
        MethodNode mth =
                top == null
                        ? null
                        : cls.searchMethodByShortId(parsed.methodId().substring(arrow + 2));
        if (mth == null || parsed.key().arg() >= mth.getMethodInfo().getArgumentsTypes().size()) {
            return Variable.unknown();
        }
        return new Variable(top, mth, name == null ? null : wrongName(name, false));
    }

    /** The name the user gave it; null if none. */
    @Nullable
    String variableName(String renameId) {
        VarIds.Parsed id = VarIds.parse(renameId);
        return names.variables.getOrDefault(id.methodId(), Map.of()).get(id.key());
    }

    /** With a null name, jadx's again. */
    void setVariable(String renameId, @Nullable String name) {
        VarIds.Parsed id = VarIds.parse(renameId);
        var ofMethod = new HashMap<>(names.variables.getOrDefault(id.methodId(), Map.of()));
        if (name == null) ofMethod.remove(id.key());
        else ofMethod.put(id.key(), name);
        if (ofMethod.isEmpty()) names.variables.remove(id.methodId());
        else names.variables.put(id.methodId(), Map.copyOf(ofMethod));
    }
}
