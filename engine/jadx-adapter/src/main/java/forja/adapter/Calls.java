package forja.adapter;

import forja.adapter.MethodCode.Insn;
import forja.adapter.MethodCode.Op;
import forja.adapter.MethodCode.Ref;
import forja.protocol.CallEdge;
import forja.protocol.CallNode;
import forja.protocol.ClassCallsResult;
import forja.protocol.MethodCallsResult;
import forja.protocol.TracePoint;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.jetbrains.annotations.Nullable;

/**
 * The calls of and to the functions of a class (S2-18), from the bytecode: the relation of a trace
 * ({@link TraceCode}) with no value to follow.
 *
 * <p>Both directions are one: who calls a function is found among {@link TraceCode#mayCall} by
 * reading what each of them calls, as for the class's own.
 *
 * <p>The calls around some functions (S2-19), which a graph opens one box at a time, are the same
 * relation asked a function at a time.
 *
 * <p>For one request and one thread, holding what {@link Traces#withCode} holds.
 */
final class Calls {

    static final int MAX_NODES = 1_500;

    /** The most functions of a graph opened by hand, and the most that one opening adds. */
    static final int MAX_SHOWN = 500;

    static final int MAX_MORE = 100;

    private static final long SLICE = TimeUnit.MILLISECONDS.toNanos(50);

    /** A function outside the APK as its id names it: {@code La/B;->m(I)V}. */
    private static final Pattern OUTSIDE =
            Pattern.compile(
                    "(\\[*L[^;]+;|\\[+[ZBSCIJFD])->([^(]+)\\(((?:\\[*(?:L[^;]+;|[ZBSCIJFD]))*)\\)"
                            + "(V|\\[*(?:L[^;]+;|[ZBSCIJFD]))");

    /** A function: one of the project, or one outside it by the name the bytecode gives it. */
    private record Target(String id, @Nullable MethodNode mth, @Nullable Ref ref) {
        static Target of(MethodNode mth) {
            return new Target(Ids.of(mth), mth, null);
        }

        static Target of(Ref ref) {
            return new Target(ref.id(), null, ref);
        }
    }

    /**
     * One function a call instruction may run.
     *
     * @param among the functions it may run when they are too many to draw; else none
     * @param named the project's function the instruction names, or null
     */
    private record Call(
            Target to,
            boolean certain,
            @Nullable String through,
            Set<MethodNode> among,
            @Nullable MethodNode named,
            int offset) {}

    /** What the code of a function calls. */
    private record Scan(
            List<Call> calls, boolean reflection, boolean dynamic, boolean javaScript) {}

    /** Who calls a function, and whether there were more than could be read. */
    private record Callers(List<MethodNode> from, boolean partial, boolean shared) {}

    /**
     * What is read for the calls around functions, kept for the project: counting goes on from
     * where the request before left it.
     */
    static final class Cache {
        private final Map<MethodNode, Scan> scans = new HashMap<>();
        private final Map<String, Callers> callers = new HashMap<>();

        /** What was read holds names: forgotten when one changes. */
        void clear() {
            scans.clear();
            callers.clear();
        }
    }

    private record EdgeKey(String from, String to, String kind) {}

    private static final class Edge {
        boolean certain;
        boolean direct;
        @Nullable String through;
        final List<TracePoint> places = new ArrayList<>();
    }

    private final TraceCode code;
    private final Runnable checkCancelled;
    private final Map<MethodNode, Scan> scans;
    private final Map<String, Target> targets = new LinkedHashMap<>();
    private final Map<EdgeKey, Edge> edges = new LinkedHashMap<>();
    private final Map<String, Integer> implementations = new HashMap<>();

    /** The ids of the class's functions that a call to one of too many may run. */
    private final Set<String> shared = new HashSet<>();

    /** The ids of the functions with an edge to one that the limit left out. */
    private final Set<String> cut = new HashSet<>();

    /** Counting stops at this {@link System#nanoTime}, once something new was read. */
    private long deadline = System.nanoTime() + TimeUnit.DAYS.toNanos(1);

    private boolean read;

    private Calls(TraceCode code, Map<MethodNode, Scan> scans, Runnable checkCancelled) {
        this.code = code;
        this.scans = scans;
        this.checkCancelled = checkCancelled;
    }

    static ClassCallsResult of(
            TraceCode code, ClassNode cls, String classId, Runnable checkCancelled) {
        return new Calls(code, new HashMap<>(), checkCancelled).graph(cls, classId);
    }

    /**
     * The calls between {@code shown} and, with {@code open} one of them, up to {@code more} of the
     * functions that call it or that it calls.
     *
     * @param callers which of the two
     * @param counting how long counting the callers of each may take
     */
    static MethodCallsResult around(
            TraceCode code,
            Cache cache,
            List<String> shown,
            @Nullable String open,
            boolean callers,
            int more,
            Duration counting,
            Runnable checkCancelled) {
        var calls = new Calls(code, cache.scans, checkCancelled);
        return calls.around(cache, shown, open, callers, more, counting);
    }

    private ClassCallsResult graph(ClassNode cls, String classId) {
        var own = new LinkedHashSet<MethodNode>();
        for (MethodNode m : cls.getMethods()) {
            if (code.real(m) == m) own.add(m);
        }
        boolean partial = false;
        var callers = new LinkedHashSet<MethodNode>();
        for (MethodNode m : own) {
            targets.put(Ids.of(m), Target.of(m));
            checkCancelled.run();
            // The first one may make a pass over all the code; it stops between classes.
            while (!code.ready(m, System.nanoTime() + TimeUnit.SECONDS.toNanos(1), checkCancelled))
                checkCancelled.run();
            int read = 0;
            for (MethodNode caller : code.mayCall(m)) {
                if (read++ == TraceCode.MAX_READ) {
                    partial = true;
                    break;
                }
                callers.add(caller);
            }
        }

        for (MethodNode m : own) {
            for (Call call : scan(m).calls) add(m, call);
        }
        for (MethodNode m : callers) {
            if (own.contains(m) || code.real(m) != m) continue;
            for (Call call : scan(m).calls) add(m, call, own);
        }
        for (Scan scan : scans.values()) {
            for (Call call : scan.calls) {
                for (MethodNode m : call.among) {
                    if (own.contains(m) && m != call.to.mth) shared.add(Ids.of(m));
                }
            }
        }
        // A call that names an abstract function of the class is a call to it too.
        for (var scan : List.copyOf(scans.entrySet())) {
            for (Call call : scan.getValue().calls) {
                Call naming = naming(call);
                if (naming != null && own.contains(naming.to.mth)) edge(scan.getKey(), naming);
            }
        }
        for (MethodNode m : own) {
            if (!m.getAccessFlags().isAbstract()) continue;
            int many = code.answering(m).many();
            if (many > 0) implementations.merge(Ids.of(m), many, Math::max);
            for (MethodNode to : implementationsOf(m)) implementation(m, to);
        }
        return result(classId, own, partial);
    }

    /** The call of another class, if it has to do with this one. */
    private void add(MethodNode from, Call call, Set<MethodNode> own) {
        if (call.to.mth != null && own.contains(call.to.mth)) add(from, call);
    }

    private void add(MethodNode from, Call call) {
        targets.putIfAbsent(call.to.id, call.to);
        if (!call.among.isEmpty()) {
            implementations.merge(call.to.id, call.among.size(), Math::max);
        }
        edge(from, call);
    }

    private void edge(MethodNode from, Call call) {
        targets.putIfAbsent(Ids.of(from), Target.of(from));
        Edge e =
                edges.computeIfAbsent(
                        new EdgeKey(Ids.of(from), call.to.id, CallEdge.CALL), k -> new Edge());
        e.certain |= call.certain;
        // Named directly by one of the calls, it goes through nothing.
        if (call.through == null) e.direct = true;
        else if (e.through == null) e.through = call.through;
        var place = new TracePoint(Ids.of(from), call.offset);
        if (e.places.size() < DataTrace.MAX_PLACES && !e.places.contains(place)) {
            e.places.add(place);
        }
    }

    /** The functions that run in place of an abstract one, when they are few enough to draw. */
    private List<MethodNode> implementationsOf(MethodNode mth) {
        if (!mth.getAccessFlags().isAbstract()) return List.of();
        return code.answering(mth).methods().stream().filter(m -> m != mth).toList();
    }

    private void implementation(MethodNode mth, MethodNode to) {
        targets.putIfAbsent(Ids.of(to), Target.of(to));
        var key = new EdgeKey(Ids.of(mth), Ids.of(to), CallEdge.IMPLEMENTATION);
        Edge e = edges.computeIfAbsent(key, k -> new Edge());
        e.certain = code.answering(mth).one();
        e.direct = true;
    }

    /**
     * A call that names an abstract function and runs another is a call to the named one too; null
     * when it is not such a call.
     */
    private static @Nullable Call naming(Call call) {
        MethodNode named = call.named;
        if (named == null || !named.getAccessFlags().isAbstract()) return null;
        if (named.equals(call.to.mth)) return null;
        return new Call(Target.of(named), true, null, Set.of(), named, call.offset);
    }

    /** Every call of {@code mth}, the ones to the abstract functions it names too. */
    private List<Call> out(MethodNode mth) {
        var out = new ArrayList<Call>();
        for (Call call : scan(mth).calls) {
            out.add(call);
            Call naming = naming(call);
            if (naming != null) out.add(naming);
        }
        return out;
    }

    private boolean calls(MethodNode from, String id) {
        return out(from).stream().anyMatch(c -> c.to.id.equals(id));
    }

    // --- Around a function -----------------------------------------------------------------------

    private MethodCallsResult around(
            Cache cache,
            List<String> shown,
            @Nullable String open,
            boolean callers,
            int more,
            Duration counting) {
        var drawn = new LinkedHashMap<String, Target>();
        Target opened = null;
        for (String id : shown) {
            Target t = resolve(id);
            drawn.put(t.id, t);
            if (id.equals(open)) opened = t;
        }
        int left = 0;
        boolean partial = false;
        if (opened != null) {
            var found = new ArrayList<Target>();
            if (callers) {
                Callers in = callers(cache, opened);
                partial = in.partial;
                for (MethodNode m : in.from) found.add(Target.of(m));
            } else {
                found.addAll(callees(opened).values());
            }
            int room = Math.min(more, MAX_SHOWN - drawn.size());
            for (Target t : found) {
                if (drawn.containsKey(t.id)) continue;
                if (room-- > 0) drawn.put(t.id, t);
                else left++;
            }
        }

        // Every call among what is on screen, however it got there.
        for (Target t : drawn.values()) {
            targets.put(t.id, t);
            if (t.mth == null) continue;
            checkCancelled.run();
            for (Call call : out(t.mth)) if (drawn.containsKey(call.to.id)) edge(t.mth, call);
            for (MethodNode to : implementationsOf(t.mth)) {
                if (drawn.containsKey(Ids.of(to))) implementation(t.mth, to);
            }
        }

        deadline = System.nanoTime() + counting.toNanos();
        read = false;
        var index = new HashMap<String, Integer>();
        var nodes = new ArrayList<CallNode>(drawn.size());
        for (Target t : drawn.values()) {
            checkCancelled.run();
            int many = manyBehind(t);
            if (many > 0) implementations.put(t.id, many);
            int in = count(cache, t);
            int out = (int) callees(t).keySet().stream().filter(id -> !id.equals(t.id)).count();
            index.put(t.id, nodes.size());
            nodes.add(node(t, in, out));
        }
        return new MethodCallsResult(nodes, edges(index), left, partial);
    }

    /** The function an id of the app names, of the APK or outside it. */
    private Target resolve(String id) {
        int arrow = id.indexOf("->");
        ClassNode cls = arrow < 0 ? null : code.classOf(id.substring(0, arrow));
        if (cls != null) {
            MethodNode m = code.method(cls, id.substring(arrow + 2), new HashSet<>());
            if (m == null) throw new UnknownNodeException(id);
            // A bridge is the function it stands for.
            return Target.of(code.real(m));
        }
        var parts = OUTSIDE.matcher(id);
        if (!parts.matches()) throw new UnknownNodeException(id);
        var ref =
                new Ref(
                        parts.group(1),
                        parts.group(2),
                        MethodCode.params(id.substring(arrow + 2)),
                        parts.group(4));
        return Target.of(ref);
    }

    /** What a function calls, itself too, in the order of its code. */
    private Map<String, Target> callees(Target t) {
        var out = new LinkedHashMap<String, Target>();
        if (t.mth == null) return out;
        for (Call call : out(t.mth)) out.putIfAbsent(call.to.id, call.to);
        for (MethodNode m : implementationsOf(t.mth)) out.putIfAbsent(Ids.of(m), Target.of(m));
        return out;
    }

    /** How many other functions call it, or -1 if there is no time left to find out. */
    private int count(Cache cache, Target t) {
        Callers found = cache.callers.get(t.id);
        if (found == null) {
            if (read && late()) return -1;
            found = callers(cache, t);
            if (found == null) return -1;
        }
        if (found.shared) shared.add(t.id);
        return (int) found.from.stream().filter(m -> !Ids.of(m).equals(t.id)).count();
    }

    private boolean late() {
        return System.nanoTime() - deadline >= 0;
    }

    /**
     * Who calls a function, in the order of their names; null if the time for counting ran out,
     * with what was read kept.
     */
    private @Nullable Callers callers(Cache cache, Target t) {
        Callers had = cache.callers.get(t.id);
        if (had != null) return had;
        Iterable<MethodNode> may;
        String shortId =
                t.mth == null
                        ? t.id.substring(t.id.indexOf("->") + 2)
                        : t.mth.getMethodInfo().getShortId();
        if (t.mth == null ? !code.outsideRead(deadline, checkCancelled) : !ready(t.mth)) {
            read = true;
            return null;
        }
        may = t.mth == null ? code.usesOutside(shortId) : code.mayCall(t.mth);
        var from = new LinkedHashSet<MethodNode>();
        boolean partial = false;
        int seen = 0;
        boolean shared = false;
        for (MethodNode m : may) {
            if (seen++ == TraceCode.MAX_READ) {
                partial = true;
                break;
            }
            if (code.real(m) != m) continue;
            if (!scans.containsKey(m)) {
                if (read && late()) return null;
                read = true;
            }
            if (calls(m, t.id) && !hidden(m)) from.add(m);
            shared |= t.mth != null && amongTooMany(m, t.mth);
        }
        if (t.mth != null) from.addAll(declarers(t.mth));
        var sorted = new ArrayList<>(from);
        sorted.sort(Comparator.comparing((MethodNode m) -> Ids.of(m)));
        var found = new Callers(sorted, partial, shared);
        cache.callers.put(t.id, found);
        return found;
    }

    /** Whether a call of {@code from} may run {@code to}, one of too many to draw. */
    private boolean amongTooMany(MethodNode from, MethodNode to) {
        return scan(from).calls.stream().anyMatch(c -> c.to.mth != to && c.among.contains(to));
    }

    private boolean ready(MethodNode mth) {
        while (!code.ready(mth, Math.min(deadline, System.nanoTime() + SLICE), checkCancelled)) {
            checkCancelled.run();
            if (late()) return false;
        }
        return true;
    }

    /** What the compiler added and nothing calls is not there to be read. */
    private boolean hidden(MethodNode mth) {
        if (!mth.getAccessFlags().isSynthetic() || mth.getMethodInfo().isClassInit()) return false;
        while (!code.ready(mth, System.nanoTime() + SLICE, checkCancelled)) checkCancelled.run();
        String id = Ids.of(mth);
        for (MethodNode m : code.mayCall(mth)) {
            if (m != mth && code.real(m) == m && calls(m, id)) return false;
        }
        // The body of a lambda linked at run time: no instruction names it, but it does run.
        return mth.getParentClass().getMethods().stream().noneMatch(m -> scan(m).dynamic);
    }

    /** The abstract functions that {@code mth} runs in place of: the other end of their edge. */
    private Set<MethodNode> declarers(MethodNode mth) {
        var flags = mth.getAccessFlags();
        var out = new LinkedHashSet<MethodNode>();
        if (flags.isStatic() || flags.isPrivate() || mth.getMethodInfo().isConstructor())
            return out;
        var names = code.names(mth).stream().map(m -> m.getMethodInfo().getShortId()).toList();
        for (ClassNode face : code.above(mth.getParentClass())) {
            for (String shortId : names) {
                MethodNode m = face.searchMethodByShortId(shortId);
                if (m != null && m != mth && implementationsOf(m).contains(mth)) out.add(m);
            }
        }
        return out;
    }

    /** How many functions a call to it may run, when they are too many to draw; else 0. */
    private int manyBehind(Target t) {
        if (t.mth != null) {
            return Usages.canOverride(t.mth) ? code.answering(t.mth).many() : 0;
        }
        return t.ref.name().startsWith("<") ? 0 : code.answering(t.ref).many();
    }

    // --- What a function calls -------------------------------------------------------------------

    private Scan scan(MethodNode mth) {
        Scan had = scans.get(mth);
        if (had != null) return had;
        checkCancelled.run();
        MethodCode in = code.of(mth);
        var calls = new ArrayList<Call>();
        boolean reflection = false;
        boolean dynamic = false;
        boolean javaScript = false;
        for (int i = 0; i < in.insns.size(); i++) {
            Insn insn = in.insns.get(i);
            if (insn.op != Op.INVOKE) continue;
            if (insn.ref == null) {
                dynamic = true;
                continue;
            }
            javaScript |= ReactNativeCalls.toJavaScript(insn.ref, code);
            if (LibraryModel.reflective(insn.ref)) reflection = true;
            else if (!superOfObject(in, i)) calls(in, i, calls);
        }
        var scan = new Scan(calls, reflection, dynamic, javaScript);
        scans.put(mth, scan);
        return scan;
    }

    /** The {@code super()} every constructor of a plain class starts with: nobody wrote it. */
    private static boolean superOfObject(MethodCode in, int at) {
        Ref ref = in.insns.get(at).ref;
        return in.mth.getMethodInfo().isConstructor()
                && ref.id().equals("Ljava/lang/Object;-><init>()V")
                && TraceCode.roots(in, at, 0).equals(Set.of(MethodCode.param(0)));
    }

    private void calls(MethodCode in, int at, List<Call> out) {
        Insn insn = in.insns.get(at);
        Ref ref = insn.ref;
        ClassNode owner = code.classOf(ref.owner());
        MethodNode named =
                owner == null ? null : code.method(owner, ref.shortId(), new HashSet<>());
        if (named != null) named = code.real(named);
        var targets = code.targets(in, at);
        if (targets.many() > 0) {
            // Too many to draw: the function the call names stands for them.
            Target to = named != null ? Target.of(named) : Target.of(targets.outside());
            out.add(new Call(to, false, null, targets.among(), named, insn.offset));
            return;
        }
        boolean certain = targets.one();
        for (MethodNode m : targets.methods()) {
            String through = null;
            if (named == null) through = through(FunctionName.of(code.root(), ref));
            else if (named != m) through = through(FunctionName.of(named));
            out.add(new Call(Target.of(m), certain, through, Set.of(), named, insn.offset));
        }
        if (targets.outside() != null) {
            var outside = Target.of(targets.outside());
            out.add(new Call(outside, certain, null, Set.of(), named, insn.offset));
        }
    }

    private static String through(FunctionName name) {
        return name.owner() + "." + name.name();
    }

    // --- The answer ------------------------------------------------------------------------------

    private ClassCallsResult result(String classId, Set<MethodNode> own, boolean partial) {
        // What the compiler added and nothing calls is not there to be read. An initialiser runs by
        // itself.
        var called = new HashSet<String>();
        for (EdgeKey k : edges.keySet()) if (!k.from.equals(k.to)) called.add(k.to);
        var unseen = new HashSet<String>();
        for (MethodNode m : own) {
            if (!m.getAccessFlags().isSynthetic() || m.getMethodInfo().isClassInit()) continue;
            if (!called.contains(Ids.of(m))) unseen.add(Ids.of(m));
        }
        edges.keySet().removeIf(k -> unseen.contains(k.from));

        var degree = new HashMap<String, Integer>();
        for (EdgeKey k : edges.keySet()) {
            degree.merge(k.from, 1, Integer::sum);
            degree.merge(k.to, 1, Integer::sum);
        }
        var mine = new ArrayList<Target>();
        for (MethodNode m : own) {
            if (!unseen.contains(Ids.of(m))) mine.add(targets.get(Ids.of(m)));
        }
        var others = new ArrayList<Target>();
        for (Target t : targets.values()) {
            boolean isOwn = t.mth != null && own.contains(t.mth);
            if (!isOwn && degree.containsKey(t.id)) others.add(t);
        }
        int total = mine.size() + others.size();
        if (total > MAX_NODES) {
            others.sort(Comparator.comparingInt((Target t) -> -degree.get(t.id)));
        }
        var kept = new ArrayList<Target>(mine);
        kept.addAll(others);
        List<Target> drawn = kept.subList(0, Math.min(total, MAX_NODES));
        if (total > drawn.size()) {
            var ids = drawn.stream().map(Target::id).collect(Collectors.toSet());
            for (EdgeKey k : edges.keySet()) {
                if (!ids.contains(k.from)) cut.add(k.to);
                if (!ids.contains(k.to)) cut.add(k.from);
            }
        }

        var index = new HashMap<String, Integer>();
        var nodes = new ArrayList<CallNode>(drawn.size());
        for (Target t : drawn) {
            checkCancelled.run();
            // Its notes say what its code does, also of one that is here only for being called.
            if (t.mth != null) scan(t.mth);
            index.put(t.id, nodes.size());
            nodes.add(node(t, -1, -1));
        }
        return new ClassCallsResult(classId, nodes, edges(index), total - drawn.size(), partial);
    }

    private List<CallEdge> edges(Map<String, Integer> index) {
        var out = new ArrayList<CallEdge>();
        edges.forEach((key, e) -> {
            Integer from = index.get(key.from);
            Integer to = index.get(key.to);
            if (from == null || to == null) return;
            out.add(
                    new CallEdge(
                            from, to, key.kind, e.certain, e.direct ? null : e.through, e.places));
        });
        out.sort(
                Comparator.comparingInt(CallEdge::from)
                        .thenComparingInt(CallEdge::to)
                        .thenComparing(CallEdge::kind));
        return out;
    }

    private CallNode node(Target t, int callers, int callees) {
        var notes = new ArrayList<String>();
        int many = implementations.getOrDefault(t.id, 0);
        if (t.mth == null) {
            FunctionName name = FunctionName.of(code.root(), t.ref);
            return node(t.id, name, t.ref.owner(), true, false, many, notes, callers, callees);
        }
        var flags = t.mth.getAccessFlags();
        if (flags.isNative()) notes.add(CallNode.NATIVE);
        if (flags.isAbstract()) notes.add(CallNode.ABSTRACT);
        Scan scan = scans.get(t.mth);
        if (scan != null && scan.reflection) notes.add(CallNode.REFLECTION);
        if (scan != null && scan.dynamic) notes.add(CallNode.DYNAMIC);
        if (ReactNativeCalls.fromJavaScript(t.mth)) notes.add(CallNode.FROM_JAVASCRIPT);
        if (scan != null && scan.javaScript) notes.add(CallNode.TO_JAVASCRIPT);
        if (code.of(t.mth).unreadable) notes.add(CallNode.UNREADABLE);
        if (code.answersOutside(t.mth)) notes.add(CallNode.OUTSIDE_CALLER);
        if (shared.contains(t.id)) notes.add(CallNode.SHARED);
        if (cut.contains(t.id)) notes.add(CallNode.CUT);
        String owner = Ids.of(t.mth.getMethodInfo().getDeclClass());
        return node(
                t.id,
                FunctionName.of(t.mth),
                owner,
                LibraryModel.isLibrary(owner),
                true,
                many,
                notes,
                callers,
                callees);
    }

    private static CallNode node(
            String id,
            FunctionName name,
            String classId,
            boolean library,
            boolean inApp,
            int implementations,
            List<String> notes,
            int callers,
            int callees) {
        return new CallNode(
                id,
                name.kind(),
                name.name(),
                name.owner(),
                name.packageName(),
                name.params(),
                classId,
                library,
                inApp,
                implementations,
                notes,
                callers,
                callees);
    }
}
