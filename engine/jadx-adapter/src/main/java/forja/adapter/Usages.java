package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeIds;
import forja.protocol.UsagePlace;
import jadx.core.dex.info.FieldInfo;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.IFieldInfoRef;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Find usages (S2-04). jadx records at load time which methods and classes use each symbol, so the
 * classes to search are known at once; the places come from the code's own annotations, so they are
 * exactly where the app draws the symbol.
 */
final class Usages {
    /** A line longer than this is cut around the name. */
    static final int MAX_TEXT = 240;

    private Usages() {}

    /** The classes to search, and whether jadx's lists may have missed some. */
    record Found(List<ClassNode> classes, boolean partial) {}

    /**
     * The top-level classes whose code may use {@code nodeId}, by full name: those jadx lists, and
     * the class that declares it (a class often uses its own members). With {@code everywhere},
     * every top-level class.
     *
     * @throws UnknownNodeException if the id is not a class, method or field of the project
     */
    static Found classes(PackageTree tree, RootNode root, String nodeId, boolean everywhere) {
        Set<ClassNode> users = new LinkedHashSet<>();
        boolean partial;
        int arrow = nodeId.indexOf("->");
        if (arrow < 0) {
            ClassNode cls = tree.clazz(nodeId);
            classUsers(users, cls);
            partial = holdsConstant(cls, globalConstants(root));
        } else {
            ClassNode cls = tree.clazz(nodeId.substring(0, arrow));
            String member = nodeId.substring(arrow + 2);
            users.add(cls);
            MethodNode mth = cls.searchMethodByShortId(member);
            FieldNode fld = mth == null ? cls.searchFieldByShortId(member) : null;
            if (mth == null && fld == null) throw new UnknownNodeException(nodeId);
            for (MethodNode m : mth != null ? mth.getUseIn() : fld.getUseIn()) {
                users.add(m.getParentClass());
            }
            partial = fld != null && globalConstants(root).contains(fld.getFieldInfo());
        }
        Set<ClassNode> tops = new LinkedHashSet<>();
        if (everywhere) tops.addAll(tree.topLevel());
        else for (ClassNode c : users) tops.add(c.getTopParentClass());
        var sorted =
                tops.stream()
                        .sorted(Comparator.comparing(c -> c.getClassInfo().getFullName()))
                        .toList();
        return new Found(sorted, partial && !everywhere);
    }

    /**
     * The constants jadx writes by name in any class: javac copied their values into the code, so
     * jadx's lists of uses never see them (S2-04).
     */
    private static Set<FieldInfo> globalConstants(RootNode root) {
        Set<FieldInfo> out = new HashSet<>();
        for (IFieldInfoRef f : root.getConstValues().getGlobalConstFields().values()) {
            out.add(f.getFieldInfo());
        }
        return out;
    }

    /** Whether {@code cls} or a class inside it declares one of {@code constants}. */
    private static boolean holdsConstant(ClassNode cls, Set<FieldInfo> constants) {
        for (FieldNode f : cls.getFields()) if (constants.contains(f.getFieldInfo())) return true;
        for (ClassNode inner : cls.getInnerClasses())
            if (holdsConstant(inner, constants)) return true;
        return false;
    }

    /**
     * The classes that use {@code cls} or any class inside it: the code names an outer class
     * whenever it names an inner one ({@code R.id.share}), and jadx records only the inner one.
     */
    private static void classUsers(Set<ClassNode> users, ClassNode cls) {
        users.add(cls);
        users.addAll(cls.getUseIn());
        for (MethodNode m : cls.getUseInMth()) users.add(m.getParentClass());
        for (ClassNode inner : cls.getInnerClasses()) classUsers(users, inner);
    }

    /**
     * Where {@code nodeId} is named in {@code code}, declarations left out. A constructor is also
     * named by {@code new Foo(…)}, which the annotations give to the class (see Annotations).
     */
    static List<UsagePlace> places(String code, List<CodeAnnotation> annotations, String nodeId) {
        String newOf = constructorClass(nodeId);
        int[] lineStarts = lineStarts(code);
        List<UsagePlace> out = new ArrayList<>();
        for (CodeAnnotation a : annotations) {
            if (a.declaration()) continue;
            boolean match =
                    a.nodeId().equals(nodeId)
                            || (newOf != null
                                    && a.nodeId().equals(newOf)
                                    && afterNew(code, a.start()));
            if (match) out.add(place(code, lineStarts, a.start(), a.end()));
        }
        return out;
    }

    /**
     * Whether the class name at {@code start} follows {@code new}: {@code new Inner(}, {@code new
     * Outer.Inner(} or {@code new com.a.Outer.Inner(}, where only the class names carry
     * annotations.
     */
    private static boolean afterNew(String code, int start) {
        int at = start;
        while (at > 0
                && (Character.isJavaIdentifierPart(code.charAt(at - 1))
                        || code.charAt(at - 1) == '.')) {
            at--;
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

    private static int[] lineStarts(String code) {
        var starts = new ArrayList<Integer>();
        starts.add(0);
        for (int i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.add(i + 1);
        return starts.stream().mapToInt(Integer::intValue).toArray();
    }

    private static UsagePlace place(String code, int[] lineStarts, int start, int end) {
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
            to = Math.min(to, from + Math.max(MAX_TEXT, end - from));
        }
        String text = code.substring(from, to);
        return new UsagePlace(start, end, line + 1, text, start - from, end - from);
    }

    /** Whether an id is something node/usages answers for (not a package, not a local). */
    static boolean searchable(String nodeId) {
        return nodeId != null
                && !NodeIds.isPackage(nodeId)
                && !nodeId.startsWith(NodeIds.LOCAL_PREFIX)
                && nodeId.length() > 2;
    }
}
