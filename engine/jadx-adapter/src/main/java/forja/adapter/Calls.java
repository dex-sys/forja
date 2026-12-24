package forja.adapter;

import forja.adapter.MethodCode.Insn;
import forja.adapter.MethodCode.Op;
import forja.adapter.MethodCode.Ref;
import forja.protocol.CallEdge;
import forja.protocol.CallNode;
import forja.protocol.ClassCallsResult;
import forja.protocol.TracePoint;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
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
import java.util.stream.Collectors;
import org.jetbrains.annotations.Nullable;

/**
 * The calls of and to the functions of a class (S2-18), from the bytecode: the relation of a trace
 * ({@link TraceCode}) with no value to follow.
 *
 * <p>Both directions are one: who calls a function is found among {@link TraceCode#mayCall} by
 * reading what each of them calls, as for the class's own.
 *
 * <p>For one request and one thread, holding what {@link Traces#withCode} holds.
 */
final class Calls {

    static final int MAX_NODES = 1_500;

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
    private record Scan(List<Call> calls, boolean reflection, boolean dynamic) {}

    private record EdgeKey(String from, String to, String kind) {}

    private static final class Edge {
        boolean certain;
        boolean direct;
        @Nullable String through;
        final List<TracePoint> places = new ArrayList<>();
    }

    private final TraceCode code;
    private final Runnable checkCancelled;
    private final Map<MethodNode, Scan> scans = new HashMap<>();
    private final Map<String, Target> targets = new LinkedHashMap<>();
    private final Map<EdgeKey, Edge> edges = new LinkedHashMap<>();
    private final Map<String, Integer> implementations = new HashMap<>();

    /** The ids of the class's functions that a call to one of too many may run. */
    private final Set<String> shared = new HashSet<>();

    /** The ids of the functions with an edge to one that the limit left out. */
    private final Set<String> cut = new HashSet<>();

    private Calls(TraceCode code, Runnable checkCancelled) {
        this.code = code;
        this.checkCancelled = checkCancelled;
    }

    static ClassCallsResult of(
            TraceCode code, ClassNode cls, String classId, Runnable checkCancelled) {
        return new Calls(code, checkCancelled).graph(cls, classId);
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
                MethodNode named = call.named;
                if (named == null || !own.contains(named)) continue;
                if (!named.getAccessFlags().isAbstract() || named.equals(call.to.mth)) continue;
                edge(
                        scan.getKey(),
                        new Call(Target.of(named), true, null, Set.of(), named, call.offset));
            }
        }
        for (MethodNode m : own) {
            if (m.getAccessFlags().isAbstract()) implementations(m);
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

    private void implementations(MethodNode mth) {
        var answer = code.answering(mth);
        if (answer.many() > 0) {
            implementations.merge(Ids.of(mth), answer.many(), Math::max);
            return;
        }
        for (MethodNode m : answer.methods()) {
            if (m == mth) continue;
            targets.putIfAbsent(Ids.of(m), Target.of(m));
            var key = new EdgeKey(Ids.of(mth), Ids.of(m), CallEdge.IMPLEMENTATION);
            Edge e = edges.computeIfAbsent(key, k -> new Edge());
            e.certain = answer.one();
            e.direct = true;
        }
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
        for (int i = 0; i < in.insns.size(); i++) {
            Insn insn = in.insns.get(i);
            if (insn.op != Op.INVOKE) continue;
            if (insn.ref == null) dynamic = true;
            else if (LibraryModel.reflective(insn.ref)) reflection = true;
            else if (!superOfObject(in, i)) calls(in, i, calls);
        }
        var scan = new Scan(calls, reflection, dynamic);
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
            if (named == null) through = through(FunctionName.of(ref));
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
            index.put(t.id, nodes.size());
            nodes.add(node(t));
        }
        var out = new ArrayList<CallEdge>();
        edges.forEach((key, e) -> {
            Integer from = index.get(key.from);
            Integer to = index.get(key.to);
            if (from == null || to == null) return;
            out.add(
                    new CallEdge(
                            from, to, key.kind, e.certain, e.direct ? null : e.through, e.places));
        });
        out.sort(Comparator.comparingInt(CallEdge::from).thenComparingInt(CallEdge::to));
        return new ClassCallsResult(classId, nodes, out, total - drawn.size(), partial);
    }

    private CallNode node(Target t) {
        var notes = new ArrayList<String>();
        int many = implementations.getOrDefault(t.id, 0);
        if (t.mth == null) {
            FunctionName name = FunctionName.of(t.ref);
            return node(t.id, name, t.ref.owner(), true, false, many, notes);
        }
        var flags = t.mth.getAccessFlags();
        if (flags.isNative()) notes.add(CallNode.NATIVE);
        if (flags.isAbstract()) notes.add(CallNode.ABSTRACT);
        Scan scan = scans.get(t.mth);
        if (scan != null && scan.reflection) notes.add(CallNode.REFLECTION);
        if (scan != null && scan.dynamic) notes.add(CallNode.DYNAMIC);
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
                notes);
    }

    private static CallNode node(
            String id,
            FunctionName name,
            String classId,
            boolean library,
            boolean inApp,
            int implementations,
            List<String> notes) {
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
                notes);
    }
}
