package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeIds;
import forja.protocol.Range;
import forja.protocol.UsagePlace;
import jadx.core.dex.info.FieldInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.IFieldInfoRef;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Supplier;
import org.jetbrains.annotations.Nullable;

/**
 * Find usages (S2-04). jadx records at load time which methods and classes use each symbol, so the
 * classes to search are known at once; the places come from the code's own annotations, so they are
 * exactly where the app draws the symbol.
 */
final class Usages {
    /** A line longer than this is cut around the name. */
    static final int MAX_TEXT = 240;

    private Usages() {}

    /**
     * The classes to search, and whether jadx's lists may have missed some.
     *
     * @param used those of {@code classes} whose own bytecode uses it: if their Java does not name
     *     it, that is to be said (#100)
     */
    record Found(List<ClassNode> classes, boolean partial, List<ClassNode> used) {}

    /**
     * The top-level classes whose code may use {@code nodeId}, by full name: those jadx lists, and
     * the class that declares it (a class often uses its own members). A method's include those of
     * the methods it overrides (see {@link #overridden}). With {@code everywhere}, every top-level
     * class.
     *
     * @param listed the top-level class whose code holds a class; null if none does. A lambda's
     *     class is not in the tree: its code is in the class that uses it
     * @throws UnknownNodeException if the id is not a class, method or field of the project
     */
    static Found classes(
            PackageTree tree,
            Function<ClassNode, ClassNode> listed,
            RootNode root,
            UseLists uses,
            String nodeId,
            boolean everywhere) {
        Set<ClassNode> users = new LinkedHashSet<>();
        // The methods that use it, by way of a function of the compiler too (#193).
        Set<MethodNode> direct = new LinkedHashSet<>();
        // Those that call a method it overrides, by the method called: they may run it.
        Map<MethodNode, Set<MethodNode>> through = new LinkedHashMap<>();
        FieldNode fld = null;
        boolean partial;
        int arrow = nodeId.indexOf("->");
        if (arrow < 0) {
            ClassNode cls = tree.clazz(nodeId);
            classUsers(users, direct, uses, cls);
            partial = holdsConstant(cls, globalConstants(root));
        } else {
            ClassNode cls = tree.clazz(nodeId.substring(0, arrow));
            String member = nodeId.substring(arrow + 2);
            users.add(cls);
            MethodNode mth = cls.searchMethodByShortId(member);
            fld = mth == null ? cls.searchFieldByShortId(member) : null;
            if (mth == null && fld == null) throw new UnknownNodeException(nodeId);
            direct.addAll(mth != null ? uses.of(mth) : uses.of(fld));
            direct.addAll(mth != null ? mth.getUseIn() : fld.getUseIn());
            if (mth != null) {
                for (MethodNode parent : overridden(mth)) {
                    // Its class too: jadx does not list every use a class makes of its own members.
                    users.add(parent.getParentClass());
                    Set<MethodNode> calls = new LinkedHashSet<>(uses.of(parent));
                    calls.addAll(parent.getUseIn());
                    through.put(parent, calls);
                    for (MethodNode m : uses.withCallers(calls)) users.add(m.getParentClass());
                }
            }
            partial = fld != null && globalConstants(root).contains(fld.getFieldInfo());
        }
        Set<ClassNode> used = new HashSet<>();
        for (MethodNode m : uses.withCallers(direct)) users.add(m.getParentClass());
        for (MethodNode m : direct) {
            // What a field starts with is written where it is declared, not as a use.
            if (fld != null && startsFields(m) && m.getParentClass() == fld.getParentClass()) {
                continue;
            }
            if (hasItsOwnCode(m)) used.add(listed.apply(m.getParentClass()));
        }
        through.forEach((parent, calls) -> {
            for (MethodNode m : calls) {
                ClassNode top = listed.apply(m.getParentClass());
                if (used.contains(top) || !hasItsOwnCode(m)) continue;
                if (mayRunAnOverride(m, parent)) used.add(top);
            }
        });
        // A class names itself all the time, and jadx leaves its own name out.
        if (arrow < 0) used.remove(listed.apply(tree.clazz(nodeId)));
        Set<ClassNode> tops = new LinkedHashSet<>();
        if (everywhere) tops.addAll(tree.topLevel());
        else for (ClassNode c : users) tops.add(listed.apply(c));
        tops.remove(null);
        var sorted =
                tops.stream()
                        .sorted(Comparator.comparing(c -> c.getClassInfo().getFullName()))
                        .toList();
        return new Found(
                sorted, partial && !everywhere, sorted.stream().filter(used::contains).toList());
    }

    /**
     * Whether what {@code mth} does is to be read in its class. An accessor or a bridge of the
     * compiler is not: jadx writes it where it is called, or leaves it out. A lambda's body is.
     */
    private static boolean hasItsOwnCode(MethodNode mth) {
        return !UseLists.isMadeByCompiler(mth) || mth.getName().startsWith("lambda$");
    }

    private static boolean startsFields(MethodNode mth) {
        return mth.getMethodInfo().isConstructor() || mth.getMethodInfo().isClassInit();
    }

    /** Whether {@code mth} calls {@code parent} other than by {@code super}. */
    private static boolean mayRunAnOverride(MethodNode mth, MethodNode parent) {
        String shortId = parent.getMethodInfo().getShortId();
        for (MethodCode.Insn i : new MethodCode(mth).insns) {
            if (i.call == MethodCode.Call.VIRTUAL
                    && i.ref != null
                    && i.ref.shortId().equals(shortId)) return true;
        }
        return false;
    }

    /**
     * The project's methods that {@code mth} implements or overrides: a call through the interface
     * or the parent class names those, and may run {@code mth}. Walked here: jadx's own list
     * (MethodOverrideAttr) stops at the first parent that has one, and mixes interfaces that have
     * nothing to do with each other.
     */
    static Set<MethodNode> overridden(MethodNode mth) {
        Set<MethodNode> out = new LinkedHashSet<>();
        if (!canOverride(mth)) return out;
        addOverridden(out, mth, mth.getParentClass(), new HashSet<>());
        // Handler<Foo>.handle(Foo) overrides handle(Object) by a bridge the compiler adds.
        for (MethodNode m : mth.getUseIn()) {
            if (isBridgeTo(m, mth)) {
                out.add(m);
                addOverridden(out, m, m.getParentClass(), new HashSet<>());
            }
        }
        return out;
    }

    private static void addOverridden(
            Set<MethodNode> out, MethodNode mth, ClassNode cls, Set<ClassNode> seen) {
        List<ArgType> parents = new ArrayList<>(cls.getInterfaces());
        if (cls.getSuperClass() != null) parents.add(cls.getSuperClass());
        for (ArgType type : parents) {
            ClassNode parent = cls.root().resolveClass(type);
            if (parent == null || !seen.add(parent)) continue;
            MethodNode m = parent.searchMethodByShortId(mth.getMethodInfo().getShortId());
            if (m != null && canOverride(m)) out.add(m);
            addOverridden(out, mth, parent, seen);
        }
    }

    /** Private methods, static ones and constructors neither override nor are overridden. */
    static boolean canOverride(MethodNode mth) {
        var flags = mth.getAccessFlags();
        return !flags.isPrivate() && !flags.isStatic() && !mth.getMethodInfo().isConstructor();
    }

    static boolean isBridgeTo(MethodNode bridge, MethodNode mth) {
        return bridge != mth
                && bridge.getParentClass() == mth.getParentClass()
                && bridge.getAccessFlags().isBridge()
                && bridge.getName().equals(mth.getName())
                && bridge.getMethodInfo().getArgsCount() == mth.getMethodInfo().getArgsCount();
    }

    /** The ids of the methods {@code nodeId} overrides; empty if it is not a method that does. */
    static Set<String> overriddenIds(PackageTree tree, String nodeId) {
        int arrow = nodeId.indexOf("->");
        if (arrow < 0) return Set.of();
        MethodNode mth;
        try {
            mth =
                    tree.clazz(nodeId.substring(0, arrow))
                            .searchMethodByShortId(nodeId.substring(arrow + 2));
        } catch (UnknownNodeException e) {
            return Set.of();
        }
        if (mth == null) return Set.of();
        Set<String> out = new HashSet<>();
        for (MethodNode m : overridden(mth)) out.add(Ids.of(m));
        return out;
    }

    /**
     * The constants jadx writes by name in any class: javac copied their values into the code, so
     * jadx's lists of uses never see them (S2-04).
     */
    static Set<FieldInfo> globalConstants(RootNode root) {
        Set<FieldInfo> out = new HashSet<>();
        for (IFieldInfoRef f : root.getConstValues().getGlobalConstFields().values()) {
            out.add(f.getFieldInfo());
        }
        return out;
    }

    /** Whether {@code cls} or a class inside it declares one of {@code constants}. */
    static boolean holdsConstant(ClassNode cls, Set<FieldInfo> constants) {
        for (FieldNode f : cls.getFields()) if (constants.contains(f.getFieldInfo())) return true;
        for (ClassNode inner : cls.getInnerClasses())
            if (holdsConstant(inner, constants)) return true;
        return false;
    }

    /**
     * The classes that use {@code cls} or any class inside it: the code names an outer class
     * whenever it names an inner one ({@code R.id.share}), and jadx records only the inner one.
     */
    private static void classUsers(
            Set<ClassNode> users, Set<MethodNode> direct, UseLists uses, ClassNode cls) {
        users.add(cls);
        users.addAll(uses.of(cls));
        users.addAll(cls.getUseIn());
        direct.addAll(uses.methodsUsing(cls));
        direct.addAll(cls.getUseInMth());
        for (ClassNode inner : cls.getInnerClasses()) classUsers(users, direct, uses, inner);
    }

    /**
     * Where {@code nodeId} is named in {@code code}, declarations left out. A constructor is also
     * named by {@code new Foo(…)}, which the annotations give to the class (see Annotations).
     *
     * @param overridden the methods {@code nodeId} overrides: calls to them count too, but for
     *     {@code super.foo()}, which never runs the one that overrides
     */
    static List<UsagePlace> places(
            String code,
            List<CodeAnnotation> annotations,
            String nodeId,
            int arity,
            Set<String> overridden) {
        String newOf = constructorClass(nodeId);
        int[] lineStarts = lineStarts(code);
        List<UsagePlace> out = new ArrayList<>();
        Supplier<List<Range>> odd = CodeNames.lazily(code);
        for (CodeAnnotation a : annotations) {
            if (a.declaration()) continue;
            boolean match =
                    a.nodeId().equals(nodeId)
                            || (overridden.contains(a.nodeId()) && !afterSuper(code, a.start()))
                            || (newOf != null
                                    && a.nodeId().equals(newOf)
                                    && afterNew(code, a.start())
                                    && callsWith(callArity(code, a.end()), arity));
            if (match) out.add(place(code, lineStarts, a.start(), a.end(), odd));
        }
        return out;
    }

    /** The call is not this class's constructor: an array, or a class inside it. */
    static final int NOT_A_CALL = -2;

    /** The arguments could not be counted: the call is kept. */
    static final int UNKNOWN = -1;

    private static boolean callsWith(int found, int arity) {
        return found != NOT_A_CALL && (found == UNKNOWN || arity == UNKNOWN || found == arity);
    }

    /**
     * How many arguments the {@code new} whose class name ends at {@code end} passes. jadx marks
     * {@code new Foo(1)} as the class, not as the constructor it calls, so overloads are told apart
     * by their number of arguments (two with as many arguments both get the call). {@link
     * #NOT_A_CALL} for {@code new Foo[n]} and for {@code Outer} in {@code new Outer.Inner()}.
     */
    static int callArity(String code, int end) {
        int i = skipSpaces(code, end);
        if (i < code.length() && code.charAt(i) == '<') { // new Foo<>(…), new Foo<String>(…)
            for (int depth = 0; i < code.length(); i++) {
                char c = code.charAt(i);
                if (c == '<') depth++;
                else if (c == '>' && --depth == 0) break;
            }
            i = skipSpaces(code, i + 1);
        }
        if (i >= code.length()) return UNKNOWN;
        char next = code.charAt(i);
        if (next == '.' || next == '[') return NOT_A_CALL;
        if (next != '(') return UNKNOWN;
        int depth = 0;
        int commas = 0;
        boolean any = false;
        for (; i < code.length(); i++) {
            char c = code.charAt(i);
            if (c == '"' || c == '\'') {
                i = literalEnd(code, i);
                any = true;
            } else if (c == '/' && code.startsWith("/*", i)) {
                int close = code.indexOf("*/", i + 2);
                if (close < 0) return UNKNOWN;
                i = close + 1;
            } else if (c == '(' || c == '[' || c == '{') {
                if (depth++ > 0) any = true;
            } else if (c == ')' || c == ']' || c == '}') {
                if (--depth == 0) return any ? commas + 1 : 0;
            } else if (c == ',' && depth == 1) {
                commas++;
            } else if (!Character.isWhitespace(c)) {
                any = true;
            }
        }
        return UNKNOWN;
    }

    private static int skipSpaces(String code, int i) {
        while (i < code.length() && Character.isWhitespace(code.charAt(i))) i++;
        return i;
    }

    /** The index of the quote that closes the string or char literal opened at {@code open}. */
    static int literalEnd(String code, int open) {
        char quote = code.charAt(open);
        for (int i = open + 1; i < code.length(); i++) {
            char c = code.charAt(i);
            if (c == '\\') i++;
            else if (c == quote || c == '\n') return i;
        }
        return code.length();
    }

    /**
     * The arguments a constructor takes in the code: its descriptor's, without the outer instance
     * an inner class receives first. {@link #UNKNOWN} if {@code nodeId} is not a constructor.
     */
    static int arity(PackageTree tree, String nodeId) {
        String clsId = constructorClass(nodeId);
        if (clsId == null) return UNKNOWN;
        ClassNode cls;
        try {
            cls = tree.clazz(clsId);
        } catch (UnknownNodeException e) {
            return UNKNOWN;
        }
        MethodNode ctor = cls.searchMethodByShortId(nodeId.substring(nodeId.indexOf("->") + 2));
        if (ctor == null) return UNKNOWN;
        var args = ctor.getMethodInfo().getArgumentsTypes();
        ClassNode outer = cls.getParentClass();
        boolean outerInstance =
                outer != cls
                        && !cls.getAccessFlags().isStatic()
                        && !args.isEmpty()
                        && args.getFirst().equals(outer.getClassInfo().getType());
        return args.size() - (outerInstance ? 1 : 0);
    }

    /** Whether the method name at {@code start} is called on {@code super}. */
    private static boolean afterSuper(String code, int start) {
        String call = "super.";
        int at = start - call.length();
        return code.startsWith(call, at)
                && (at == 0 || !Character.isJavaIdentifierPart(code.codePointBefore(at)));
    }

    /** Whether the class name that starts at {@code start} follows {@code new}. */
    private static boolean afterNew(String code, int start) {
        int at = start;
        while (at > 0) {
            int before = code.codePointBefore(at);
            if (!Character.isJavaIdentifierPart(before) && before != '.') break;
            at -= Character.charCount(before);
        }
        return code.startsWith("new ", at - 4);
    }

    /** For a constructor's id, its class; else null. */
    private static String constructorClass(String nodeId) {
        int arrow = nodeId.indexOf("->");
        return arrow >= 0 && nodeId.startsWith("<init>(", arrow + 2)
                ? nodeId.substring(0, arrow)
                : null;
    }

    static int[] lineStarts(String code) {
        var starts = new ArrayList<Integer>();
        starts.add(0);
        for (int i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.add(i + 1);
        return starts.stream().mapToInt(Integer::intValue).toArray();
    }

    /**
     * @param oddNames for a line of Java, the names of {@code code} that are not ASCII (see {@link
     *     CodeNames}), asked for only if the line shown needs them; null for other text
     */
    static UsagePlace place(
            String code,
            int[] lineStarts,
            int start,
            int end,
            @Nullable Supplier<List<Range>> oddNames) {
        int index = java.util.Arrays.binarySearch(lineStarts, start);
        int line = index >= 0 ? index : -index - 2; // the last line start at or before `start`
        int lineStart = lineStarts[line];
        int lineEnd = line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : code.length();
        int from = lineStart;
        while (from < start && Character.isWhitespace(code.charAt(from))) from++;
        int to = lineEnd;
        while (to > end && Character.isWhitespace(code.charAt(to - 1))) to--;
        // A very long line: keep the name, with some context on each side.
        if (to - from > MAX_TEXT) {
            int before = Math.max(0, (MAX_TEXT - (end - start)) / 3);
            from = Math.max(from, start - before);
            to = Math.min(to, from + MAX_TEXT);
        }
        String text = code.substring(from, to);
        // A match longer than the line shown (a search's, S2-07) is marked to the end of it.
        return new UsagePlace(
                start,
                end,
                line + 1,
                text,
                start - from,
                Math.min(end - from, text.length()),
                oddNames == null || CodeNames.ascii(text) ? null : within(oddNames.get(), from, to),
                null);
    }

    /** The names that fall in {@code from..to}, as offsets in it; null if none does. */
    private static @Nullable List<Range> within(List<Range> names, int from, int to) {
        var out = new ArrayList<Range>();
        for (Range r : names) {
            if (r.end() <= from || r.start() >= to) continue;
            out.add(new Range(Math.max(r.start(), from) - from, Math.min(r.end(), to) - from));
        }
        return out.isEmpty() ? null : out;
    }

    /** Whether an id is something node/usages answers for (not a package, not a local). */
    static boolean searchable(String nodeId) {
        return nodeId != null
                && !NodeIds.isPackage(nodeId)
                && !nodeId.startsWith(NodeIds.LOCAL_PREFIX)
                && nodeId.length() > 2;
    }
}
