package forja.adapter;

import forja.adapter.MethodCode.Insn;
import forja.adapter.MethodCode.Op;
import forja.adapter.MethodCode.Ref;
import forja.adapter.MethodCode.Use;
import forja.adapter.TraceCode.Site;
import forja.adapter.TraceCode.Sites;
import forja.adapter.TraceCode.Targets;
import jadx.core.codegen.TypeGen;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.jetbrains.annotations.Nullable;

/**
 * Follows a value through the functions of the project (RF-57, ADR-0006), forward, to where it
 * goes, and backward, to where it comes from. The answer is a graph: a node per function the value
 * is in, and an edge per way it passes from one to another.
 *
 * <p>It walks definitions (see {@link MethodCode}). A function is entered in a {@link Scope}, which
 * remembers who the value came from: what it returns goes back to them and to nobody else, so two
 * callers of the same function do not mix (the tabulation of Reps, Horwitz and Sagiv). Only the
 * function the trace starts in, and those reached going out of it, give it to every caller.
 *
 * <p>A step the code states is <em>certain</em>. It is <em>possible</em> when the bytecode leaves
 * it open (several functions may answer a call, a field is written in more places) or when it is
 * supposed (what a function of a library does, what an array or a list holds), and so is all that
 * comes after it. Where a path is not followed, the node says why ({@link Cut}).
 */
final class DataTrace {

    enum Way {
        /** Passed as argument {@link Edge#arg}, from the caller to the function called. */
        ARGUMENT,
        /** Returned, from the function called to its caller. */
        RETURN,
        /** Written to a field by one and read by the other. */
        FIELD
    }

    /** Why a path ends in a function without the trace knowing how it goes on. */
    enum Cut {
        /** The graph has as many functions as asked for. */
        LIMIT,
        /** Any of too many functions may answer the call. */
        MANY_TARGETS,
        /** Too many functions to read to find who calls it, or who uses the field. */
        MANY_USERS,
        /** Written in native code. */
        NATIVE,
        /** Its bytecode is broken. */
        UNREADABLE,
        /** Called through an interface or abstract class nobody implements in the APK. */
        NO_IMPLEMENTATION,
        /** Nobody in the APK calls it: reflection does, or nobody. */
        NO_CALLERS,
        /** Android or a library calls it, and nobody in the APK does: {@code onCreate}. */
        OUTSIDE_CALLER,
        /** Decided at run time by its name: reflection. */
        REFLECTION,
        /** Linked at run time by a bootstrap method, as some lambdas are: invokedynamic. */
        DYNAMIC,
        /** Thrown as an exception. */
        THROWN,
        /** Kept in a field of a class outside the APK. */
        OUTSIDE_FIELD,
        /** Read from a field that nothing in the APK writes. */
        NEVER_WRITTEN
    }

    /** A place in the bytecode of a method: the instruction, or {@code -1 - parameter}. */
    record Place(MethodNode mth, int offset) {}

    static final class Node {
        final String id;
        final Ref ref; // name, class and types; a field's has no args
        final @Nullable MethodNode mth; // null outside the project
        final @Nullable FieldNode field; // only for the field a trace starts in
        final boolean isStatic;
        final boolean library;
        boolean origin;

        /** Where the value enters the function; null in one the trace does not look into. */
        @Nullable Place enter;

        final Map<Cut, Integer> cuts = new EnumMap<>(Cut.class);

        /** The functions left out, and by how many steps: {@link Cut#LIMIT}. */
        final Map<String, Integer> left = new HashMap<>();

        private Node(
                String id,
                Ref ref,
                @Nullable MethodNode mth,
                @Nullable FieldNode field,
                boolean isStatic,
                boolean library) {
            this.id = id;
            this.ref = ref;
            this.mth = mth;
            this.field = field;
            this.isStatic = isStatic;
            this.library = library;
        }
    }

    static final class Edge {
        final Node from;
        final Node to;
        final Way way;

        /** The argument, by its position in the bytecode ({@code this} is 0); -1 if not one. */
        final int arg;

        final @Nullable FieldNode field;

        boolean certain;
        boolean ahead; // found going to where the value goes
        boolean behind; // found going to where it comes from
        final List<Place> places = new ArrayList<>();

        private Edge(Node from, Node to, Way way, int arg, @Nullable FieldNode field) {
            this.from = from;
            this.to = to;
            this.way = way;
            this.arg = arg;
            this.field = field;
        }
    }

    private record EdgeKey(String from, String to, Way way, int arg, @Nullable FieldNode field) {}

    /** Places kept of an edge: a function called in a thousand places is one edge. */
    static final int MAX_PLACES = 20;

    /** The port of a scope the value may leave to any caller. */
    private static final int OPEN = -1;

    /** The port of a scope entered backward, by what the function returns. */
    private static final int RESULT = -2;

    private record ScopeKey(MethodNode mth, int port, boolean certain, boolean ahead) {}

    /**
     * A function the value is in, and how it got in: the parameter, {@link #OPEN} or {@link
     * #RESULT}.
     */
    private static final class Scope {
        final MethodCode code;
        final Node node;
        final int port;
        final boolean ahead;
        final Map<Integer, Boolean> known = new HashMap<>(); // definition: whether certain
        final Map<Caller, Boolean> callers = new LinkedHashMap<>();
        final Map<Integer, Boolean> exits = new HashMap<>(); // the result, or a parameter

        Scope(MethodCode code, Node node, int port, boolean ahead) {
            this.code = code;
            this.node = node;
            this.port = port;
            this.ahead = ahead;
        }
    }

    /** Who entered a scope: the call {@code insn}, in {@code scope}. */
    private record Caller(Scope scope, int insn) {}

    private sealed interface Step {}

    private record Fact(Scope scope, int definition, boolean certain) implements Step {}

    /** The value leaves an {@link #OPEN} scope to all who call its function: see {@link #exit}. */
    private record Leaving(Scope scope, int port, boolean certain) implements Step {}

    /** What a field holds, where a trace starts. */
    private record Start(FieldNode fld, Node node) implements Step {}

    /** Steps to do. What is certain first: at the limit, it is what the graph must hold. */
    private static final class Steps {
        private final ArrayDeque<Step> sure = new ArrayDeque<>();
        private final ArrayDeque<Step> possible = new ArrayDeque<>();

        void add(Step s) {
            (certain(s) ? sure : possible).add(s);
        }

        /** Those of {@code other}, that has none then. */
        void take(Steps other) {
            sure.addAll(other.sure);
            possible.addAll(other.possible);
            other.sure.clear();
            other.possible.clear();
        }

        boolean isEmpty() {
            return sure.isEmpty() && possible.isEmpty();
        }

        ArrayDeque<Step> next() {
            return sure.isEmpty() ? possible : sure;
        }
    }

    /**
     * What there was no room for: the steps that found it, to do again, and where each function
     * would hang. A step may leave out several, at more than one node.
     */
    private static final class LeftOut {
        private record Where(Node from, String id) {}

        private final Map<Step, Set<Where>> steps = new LinkedHashMap<>();
        private final Map<String, Set<Step>> byId = new HashMap<>();

        void add(Step step, Node from, String id) {
            var where = steps.computeIfAbsent(step, k -> new LinkedHashSet<>());
            if (!where.add(new Where(from, id))) return;
            byId.computeIfAbsent(id, k -> new LinkedHashSet<>()).add(step);
            from.left.merge(id, 1, Integer::sum);
            count(from);
        }

        List<Step> all() {
            return List.copyOf(steps.keySet());
        }

        /** The steps that left something out at {@code node}. */
        List<Step> at(Node node) {
            return steps.entrySet().stream()
                    .filter(e -> e.getValue().stream().anyMatch(w -> w.from == node))
                    .map(Map.Entry::getKey)
                    .toList();
        }

        /** The steps that left out the function {@code id}. */
        List<Step> of(String id) {
            return List.copyOf(byId.getOrDefault(id, Set.of()));
        }

        /** {@code step} is to be done again: nothing is left out by it any more. */
        void remove(Step step) {
            for (Where w : steps.remove(step)) {
                Set<Step> in = byId.get(w.id);
                if (in != null && in.remove(step) && in.isEmpty()) byId.remove(w.id);
                w.from.left.computeIfPresent(w.id, (id, n) -> n == 1 ? null : n - 1);
                count(w.from);
            }
        }

        private static void count(Node node) {
            if (node.left.isEmpty()) node.cuts.remove(Cut.LIMIT);
            else node.cuts.put(Cut.LIMIT, node.left.size());
        }
    }

    private final TraceCode code;
    private int limit;
    private final Map<String, Node> nodes = new LinkedHashMap<>();
    private final Map<EdgeKey, Edge> edges = new LinkedHashMap<>();
    private final Map<ScopeKey, Scope> scopes = new HashMap<>();
    private final Map<FieldNode, Boolean> fieldsAhead = new HashMap<>();
    private final Map<FieldNode, Boolean> fieldsBehind = new HashMap<>();

    /** What comes of the function {@link #expand} was asked for: before anything else. */
    private final Steps asked = new Steps();

    private final Steps steps = new Steps();

    /**
     * Steps that left out a function another one has added since. They are linked to what there is
     * and add nothing: nobody asked to follow them.
     */
    private final Steps links = new Steps();

    private final LeftOut leftOut = new LeftOut();

    /** The queue of the step under way: what comes of it goes there too. */
    private Steps queue = steps;

    /** The step under way. All may run again: what they find is only added once. */
    private Step now;

    private DataTrace(TraceCode code, int limit) {
        this.code = code;
        this.limit = limit;
    }

    /** Traces the value that {@code definitions} give in {@code mth}: a variable, a parameter. */
    static DataTrace of(
            TraceCode code, MethodNode mth, Collection<Integer> definitions, int limit) {
        var trace = new DataTrace(code, limit);
        Node origin = Objects.requireNonNull(trace.node(mth));
        origin.origin = true;
        for (boolean ahead : new boolean[] {true, false}) {
            Scope scope = trace.scope(mth, origin, OPEN, true, ahead);
            for (int d : definitions) trace.fact(scope, d, true);
        }
        return trace;
    }

    /** Traces what a field holds: the node it starts in is the field. */
    static DataTrace of(TraceCode code, FieldNode fld, int limit) {
        var trace = new DataTrace(code, limit);
        var info = fld.getFieldInfo();
        String id = Ids.of(fld);
        var ref =
                new Ref(
                        Ids.of(info.getDeclClass()),
                        info.getName(),
                        null,
                        id.substring(id.lastIndexOf(':') + 1));
        var origin = new Node(id, ref, null, fld, fld.isStatic(), false);
        origin.origin = true;
        trace.nodes.put(id, origin);
        trace.steps.add(new Start(fld, origin));
        return trace;
    }

    Collection<Node> nodes() {
        return nodes.values();
    }

    Collection<Edge> edges() {
        return edges.values();
    }

    /**
     * Makes room for {@code more} functions, for what {@link Cut#LIMIT} stopped at the node {@code
     * id}, or at all of them if it is null. Nothing is followed until {@link #run}.
     *
     * @return whether there is something to follow there
     */
    boolean expand(@Nullable String id, int more, int most) {
        if (nodes.size() >= most) return false;
        Node node = id == null ? null : nodes.get(id);
        if (id != null && node == null) return false;
        List<Step> again = node == null ? leftOut.all() : leftOut.at(node);
        if (again.isEmpty()) return false;
        limit = Math.min(most, nodes.size() + more);
        // What was asked for before, and stopped, is no longer the first.
        steps.take(asked);
        if (node == null) steps.take(links);
        for (Step s : again) {
            leftOut.remove(s);
            (node == null ? steps : asked).add(s);
        }
        return true;
    }

    private static boolean certain(Step step) {
        return switch (step) {
            case Fact f -> f.certain;
            case Leaving l -> l.certain;
            case Start s -> true;
        };
    }

    /** How many functions it may have. */
    int limit() {
        return limit;
    }

    /** Whether there is nothing left to follow. */
    boolean done() {
        return asked.isEmpty() && steps.isEmpty() && links.isEmpty();
    }

    /**
     * Goes on for about {@code nanos}, or to the end.
     *
     * @param checkCancelled called between steps; throws to stop. The trace may go on later.
     */
    void run(long nanos, Runnable checkCancelled) {
        long until = System.nanoTime() + nanos;
        while (!done() && System.nanoTime() - until < 0) {
            checkCancelled.run();
            queue = !asked.isEmpty() ? asked : !steps.isEmpty() ? steps : links;
            var next = queue.next();
            now = next.element();
            if (!ready(now, until, checkCancelled)) return;
            switch (now) {
                case Start s -> {
                    next.remove();
                    read(s.fld, s.node, true);
                    written(s.fld, s.node, true);
                }
                case Fact f -> {
                    next.remove();
                    if (f.scope.ahead) ahead(f);
                    else behind(f);
                }
                case Leaving l -> {
                    next.remove();
                    if (l.scope.ahead) returnToAll(l.scope, l.certain);
                    else takeFromAll(l.scope, l.port, l.certain);
                }
            }
        }
    }

    /**
     * Whether what {@code step} looks for in other functions is read: it may be in thousands, more
     * than there is time for in one go.
     */
    private boolean ready(Step step, long until, Runnable checkCancelled) {
        return switch (step) {
            case Start s -> code.usesReady(s.fld, until, checkCancelled);
            case Leaving l -> code.callersReady(l.scope.code.mth, until, checkCancelled);
            case Fact f -> {
                for (Ref ref : fields(f)) {
                    FieldNode fld = code.field(ref);
                    if (fld != null && !code.usesReady(fld, until, checkCancelled)) yield false;
                }
                yield true;
            }
        };
    }

    /** The fields {@link #ahead} or {@link #behind} goes through. */
    private static List<Ref> fields(Fact f) {
        MethodCode in = f.scope.code;
        List<Ref> out = new ArrayList<>();
        if (!f.scope.ahead) {
            Insn insn = MethodCode.isParam(f.definition) ? null : in.insns.get(f.definition);
            if (insn != null && insn.op == Op.FIELD_GET) out.add(insn.ref);
            return out;
        }
        for (Use use : in.uses(f.definition)) {
            Insn insn = in.insns.get(use.insn());
            int arg = use.arg();
            if (insn.op == Op.FIELD_PUT && arg == 0) out.add(insn.ref);
            // Put inside an object that a field holds: see keep.
            int holder = -1;
            if (insn.op == Op.ARRAY_PUT && arg == 0) holder = 1;
            if (insn.op == Op.INVOKE
                    && insn.ref != null
                    && LibraryModel.keepsIt(insn.ref, insn.isStatic, arg)) {
                holder = 0;
            }
            if (holder < 0) continue;
            for (int d : TraceCode.roots(in, use.insn(), holder)) {
                if (MethodCode.isParam(d)) continue;
                Insn from = in.insns.get(d);
                if (from.op == Op.FIELD_GET) out.add(from.ref);
            }
        }
        return out;
    }

    // --- Forward: who reads the value ------------------------------------------------------------

    private void ahead(Fact f) {
        MethodCode in = f.scope.code;
        for (Use use : in.uses(f.definition)) {
            Insn insn = in.insns.get(use.insn());
            int arg = use.arg();
            switch (insn.op) {
                case MOVE, COMPUTE -> fact(f.scope, use.insn(), f.certain);
                case ARRAY_GET -> {
                    if (arg == 0) fact(f.scope, use.insn(), f.certain);
                }
                case ARRAY_OF -> fact(f.scope, use.insn(), false);
                case ARRAY_PUT -> {
                    if (arg == 0) keep(f.scope, use.insn(), 1);
                }
                case FIELD_PUT -> {
                    if (arg == 0) put(f.scope, use.insn(), insn.ref, f.certain);
                }
                case INVOKE -> pass(f, use.insn(), arg);
                case RETURN -> {
                    exit(f.scope, RESULT, f.certain);
                }
                case THROW -> cut(f.scope.node, Cut.THROWN, 1);
                default -> {}
            }
        }
    }

    /** The value is argument {@code arg} of the call {@code at}. */
    private void pass(Fact f, int at, int arg) {
        Insn insn = f.scope.code.insns.get(at);
        if (insn.ref == null) {
            cut(f.scope.node, Cut.DYNAMIC, 1);
            return;
        }
        Targets targets = code.targets(f.scope.code, at);
        if (targets.many() > 0) cut(f.scope.node, Cut.MANY_TARGETS, targets.many());
        boolean sure = f.certain && targets.one();
        for (MethodNode t : targets.methods()) {
            Node to = follow(f.scope.node, t);
            if (to == null) continue;
            edge(f.scope.node, to, Way.ARGUMENT, arg, null, sure, true, place(f.scope, at));
            if (to.library || !looksInto(to)) {
                through(f.scope, at, arg, to, sure);
            } else {
                Scope s = scope(t, to, arg, sure, true);
                fact(s, MethodCode.param(arg), sure);
                enter(s, f.scope, at);
            }
        }
        if (targets.outside() != null) {
            // list.add(x), of the list that holds the value: it goes nowhere.
            if (arg == 0 && LibraryModel.onlyKeeps(insn.ref, insn.isStatic)) return;
            Node to = outside(f.scope.node, targets.outside(), insn.isStatic);
            if (to == null) return;
            // The function named is called, whatever else may answer in its place.
            edge(f.scope.node, to, Way.ARGUMENT, arg, null, sure, true, place(f.scope, at));
            through(f.scope, at, arg, to, sure);
        }
    }

    /** The value went into a function that is not looked into: where it may come out. */
    private void through(Scope scope, int at, int arg, Node to, boolean certain) {
        Insn insn = scope.code.insns.get(at);
        Ref ref = insn.ref;
        if (LibraryModel.reflective(ref)) cut(to, Cut.REFLECTION, 1);
        boolean same = LibraryModel.returnsSame(ref, insn.isStatic, arg);
        if (insn.result >= 0 && (same || LibraryModel.returnsIt(ref, insn.isStatic, arg))) {
            boolean sure = same && certain;
            edge(to, scope.node, Way.RETURN, -1, null, sure, true, place(scope, at));
            fact(scope, at, sure);
        }
        if (LibraryModel.keepsIt(ref, insn.isStatic, arg)) keep(scope, at, 0);
        if (!to.library) return;
        for (int a = insn.isStatic ? 0 : 1; a < insn.args.length; a++) {
            callBack(scope, at, arg, a, to);
        }
    }

    /**
     * A library that has the value and a callback, argument {@code back}, may hand it the value:
     * {@code view.setOnClickListener(listener)} ends in {@code onClick(view)}.
     */
    private void callBack(Scope scope, int at, int arg, int back, Node from) {
        String given = arg == back ? null : TraceCode.argument(scope.code.insns.get(at), arg);
        TraceCode.Callbacks callbacks = code.callbacks(scope.code, at, back, given);
        if (callbacks.many() > 0) cut(from, Cut.MANY_TARGETS, callbacks.many());
        if (callbacks.dynamic()) cut(from, Cut.DYNAMIC, 1);
        for (TraceCode.Callback c : callbacks.found()) {
            Node to = follow(from, c.mth());
            if (to == null) continue;
            edge(from, to, Way.ARGUMENT, c.param(), null, false, true, place(scope, at));
            if (to.library || !looksInto(to)) continue;
            // What it returns goes to the library: nobody here waits for it.
            fact(scope(c.mth(), to, c.param(), false, true), MethodCode.param(c.param()), false);
        }
    }

    /** The value goes inside the object that is argument {@code arg} of {@code at}. */
    private void keep(Scope scope, int at, int arg) {
        for (int d : TraceCode.roots(scope.code, at, arg)) {
            fact(scope, d, false);
            if (MethodCode.isParam(d)) continue;
            Insn insn = scope.code.insns.get(d);
            // this.list.add(x): the field holds it now.
            if (insn.op == Op.FIELD_GET) put(scope, d, insn.ref, false);
        }
    }

    /** The value is written to a field by instruction {@code at}. */
    private void put(Scope scope, int at, Ref ref, boolean certain) {
        FieldNode fld = code.field(ref);
        if (fld == null) {
            cut(scope.node, Cut.OUTSIDE_FIELD, 1);
            return;
        }
        read(fld, scope.node, certain && code.writes(fld).sites().size() == 1);
    }

    /** {@code from} writes the value to {@code fld}: it goes to all who read it. */
    private void read(FieldNode fld, Node from, boolean certain) {
        Sites reads = code.reads(fld);
        if (reads.partial()) cut(from, Cut.MANY_USERS, reads.sites().size());
        for (Site s : reads.sites()) {
            Node to = follow(from, s.mth());
            if (to == null) continue;
            Scope scope = scope(s.mth(), to, OPEN, true, true);
            if (to != from) {
                edge(from, to, Way.FIELD, -1, fld, certain, true, place(scope, s.insn()));
            }
            fact(scope, s.insn(), certain);
        }
    }

    private void returnToAll(Scope scope, boolean certain) {
        Sites callers = callers(scope);
        for (Site s : callers.sites()) {
            if (code.of(s.mth()).insns.get(s.insn()).result < 0) continue; // nobody keeps it
            Node to = follow(scope.node, s.mth());
            if (to == null) continue;
            Scope caller = scope(s.mth(), to, OPEN, true, true);
            boolean sure = certain && s.one();
            edge(scope.node, to, Way.RETURN, -1, null, sure, true, place(caller, s.insn()));
            fact(caller, s.insn(), sure);
        }
    }

    // --- Backward: what gives the value ----------------------------------------------------------

    private void behind(Fact f) {
        MethodCode in = f.scope.code;
        int d = f.definition;
        contents(f);
        if (MethodCode.isParam(d)) {
            exit(f.scope, MethodCode.paramOf(d), f.certain);
            return;
        }
        Insn insn = in.insns.get(d);
        switch (insn.op) {
            case MOVE, COMPUTE -> {
                for (int a = 0; a < insn.args.length; a++) source(f.scope, d, a, f.certain);
            }
            case ARRAY_GET -> source(f.scope, d, 0, f.certain);
            case ARRAY_OF -> {
                for (int a = 0; a < insn.args.length; a++) source(f.scope, d, a, false);
            }
            case FIELD_GET -> {
                FieldNode fld = code.field(insn.ref);
                if (fld == null) cut(f.scope.node, Cut.OUTSIDE_FIELD, 1);
                else written(fld, f.scope.node, f.certain);
            }
            case INVOKE -> returned(f, d);
            default -> {}
        }
    }

    /** What reaches argument {@code arg} of {@code at} is the value too. */
    private void source(Scope scope, int at, int arg, boolean certain) {
        for (int d : scope.code.definitions(at, arg)) fact(scope, d, certain);
    }

    /** The value may be inside an object: what this function puts in it. */
    private void contents(Fact f) {
        MethodCode in = f.scope.code;
        for (Use use : in.uses(f.definition)) {
            Insn insn = in.insns.get(use.insn());
            if (insn.op == Op.ARRAY_PUT && use.arg() == 1) {
                source(f.scope, use.insn(), 0, false);
            } else if (insn.op == Op.INVOKE
                    && use.arg() == 0
                    && insn.ref != null
                    && !insn.isStatic) {
                for (int a = 1; a < insn.args.length; a++) {
                    if (!LibraryModel.keepsIt(insn.ref, false, a)) continue;
                    Targets targets = code.targets(in, use.insn());
                    if (targets.outside() == null) continue;
                    Node to = outside(f.scope.node, targets.outside(), false);
                    if (to == null) continue;
                    Place at = place(f.scope, use.insn());
                    edge(f.scope.node, to, Way.ARGUMENT, a, null, false, false, at);
                    source(f.scope, use.insn(), a, false);
                }
            }
        }
    }

    /** The value is what the call {@code at} returns. */
    private void returned(Fact f, int at) {
        Insn insn = f.scope.code.insns.get(at);
        if (insn.ref == null) {
            cut(f.scope.node, Cut.DYNAMIC, 1);
            return;
        }
        Targets targets = code.targets(f.scope.code, at);
        if (targets.many() > 0) cut(f.scope.node, Cut.MANY_TARGETS, targets.many());
        boolean sure = f.certain && targets.one();
        for (MethodNode t : targets.methods()) {
            Node from = follow(f.scope.node, t);
            if (from == null) continue;
            edge(from, f.scope.node, Way.RETURN, -1, null, sure, false, place(f.scope, at));
            if (from.library || !looksInto(from)) {
                madeFrom(f, at, from, sure);
            } else {
                Scope s = scope(t, from, RESULT, sure, false);
                for (int i = 0; i < s.code.insns.size(); i++) {
                    if (s.code.insns.get(i).op == Op.RETURN) source(s, i, 0, sure);
                }
                enter(s, f.scope, at);
            }
        }
        if (targets.outside() != null) {
            Node from = outside(f.scope.node, targets.outside(), insn.isStatic);
            if (from == null) return;
            edge(from, f.scope.node, Way.RETURN, -1, null, sure, false, place(f.scope, at));
            madeFrom(f, at, from, sure);
        }
    }

    /** What a function that is not looked into may have made the value from. */
    private void madeFrom(Fact f, int at, Node from, boolean certain) {
        Insn insn = f.scope.code.insns.get(at);
        if (LibraryModel.reflective(insn.ref)) cut(from, Cut.REFLECTION, 1);
        for (int a = 0; a < insn.args.length; a++) {
            boolean same = LibraryModel.returnsSame(insn.ref, insn.isStatic, a);
            if (!same && !LibraryModel.returnsIt(insn.ref, insn.isStatic, a)) continue;
            boolean sure = certain && same;
            edge(f.scope.node, from, Way.ARGUMENT, a, null, sure, false, place(f.scope, at));
            source(f.scope, at, a, sure);
        }
    }

    /** {@code to} reads the value from {@code fld}: it comes from all who write it. */
    private void written(FieldNode fld, Node to, boolean certain) {
        Sites writes = code.writes(fld);
        if (writes.partial()) cut(to, Cut.MANY_USERS, writes.sites().size());
        if (writes.sites().isEmpty()) cut(to, Cut.NEVER_WRITTEN, 1);
        boolean sure = certain && writes.sites().size() == 1;
        for (Site s : writes.sites()) {
            Node from = follow(to, s.mth());
            if (from == null) continue;
            Scope scope = scope(s.mth(), from, OPEN, true, false);
            if (from != to) {
                edge(from, to, Way.FIELD, -1, fld, sure, false, place(scope, s.insn()));
            }
            source(scope, s.insn(), 0, sure);
        }
        // What others put inside the list the field holds.
        String id = Ids.of(fld);
        if (!LibraryModel.container(id.substring(id.lastIndexOf(':') + 1))) return;
        for (Site s : code.reads(fld).sites()) {
            if (!fills(code.of(s.mth()), s.insn())) continue;
            Node from = follow(to, s.mth());
            if (from == null) continue;
            Scope scope = scope(s.mth(), from, OPEN, true, false);
            if (from != to) {
                edge(from, to, Way.FIELD, -1, fld, false, false, place(scope, s.insn()));
            }
            contents(new Fact(scope, s.insn(), false));
        }
    }

    /** Whether something is put in the object {@code definition} gives. */
    private static boolean fills(MethodCode in, int definition) {
        for (Use use : in.uses(definition)) {
            Insn insn = in.insns.get(use.insn());
            if (insn.op == Op.ARRAY_PUT && use.arg() == 1) return true;
            if (insn.op != Op.INVOKE || use.arg() != 0 || insn.isStatic || insn.ref == null) {
                continue;
            }
            for (int a = 1; a < insn.args.length; a++) {
                if (LibraryModel.keepsIt(insn.ref, false, a)) return true;
            }
        }
        return false;
    }

    private void takeFromAll(Scope scope, int param, boolean certain) {
        Sites callers = callers(scope);
        for (Site s : callers.sites()) {
            Node from = follow(scope.node, s.mth());
            if (from == null) continue;
            Scope caller = scope(s.mth(), from, OPEN, true, false);
            boolean sure = certain && s.one();
            edge(from, scope.node, Way.ARGUMENT, param, null, sure, false, place(caller, s.insn()));
            source(caller, s.insn(), param, sure);
        }
    }

    private Sites callers(Scope scope) {
        Sites callers = code.callers(scope.code.mth);
        if (callers.partial()) cut(scope.node, Cut.MANY_USERS, callers.sites().size());
        if (callers.many() > 0) cut(scope.node, Cut.MANY_TARGETS, callers.many());
        else if (callers.sites().isEmpty()) uncalled(scope);
        return callers;
    }

    private void uncalled(Scope scope) {
        boolean outside = code.answersOutside(scope.code.mth);
        cut(scope.node, outside ? Cut.OUTSIDE_CALLER : Cut.NO_CALLERS, 1);
    }

    // --- Scopes ----------------------------------------------------------------------------------

    private Scope scope(MethodNode mth, Node node, int port, boolean certain, boolean ahead) {
        return scopes.computeIfAbsent(
                new ScopeKey(mth, port, certain, ahead),
                k -> new Scope(code.of(mth), node, port, ahead));
    }

    /** {@code from} enters {@code scope} by its call {@code at}: it gets what already came out. */
    private void enter(Scope scope, Scope from, int at) {
        var caller = new Caller(from, at);
        if (scope.callers.putIfAbsent(caller, true) != null) return;
        for (var e : List.copyOf(scope.exits.entrySet())) {
            deliver(scope, caller, e.getKey(), e.getValue());
        }
    }

    /** The value comes out of {@code scope} by its result or, backward, by a parameter. */
    private void exit(Scope scope, int port, boolean certain) {
        Boolean had = scope.exits.get(port);
        if (had != null && (had || !certain)) return;
        scope.exits.put(port, certain);
        if (scope.port == OPEN) queue.add(new Leaving(scope, port, certain));
        for (Caller c : List.copyOf(scope.callers.keySet())) deliver(scope, c, port, certain);
    }

    private void deliver(Scope scope, Caller to, int port, boolean certain) {
        Node caller = to.scope.node;
        Place at = place(to.scope, to.insn);
        if (scope.ahead) {
            if (to.scope.code.insns.get(to.insn).result < 0) return; // nobody keeps it
            edge(scope.node, caller, Way.RETURN, -1, null, certain, true, at);
            fact(to.scope, to.insn, certain);
        } else {
            edge(caller, scope.node, Way.ARGUMENT, port, null, certain, false, at);
            source(to.scope, to.insn, port, certain);
        }
    }

    private void fact(Scope scope, int definition, boolean certain) {
        Boolean had = scope.known.get(definition);
        if (had != null && (had || !certain)) return;
        scope.known.put(definition, certain);
        if (scope.node.enter == null) {
            boolean param = MethodCode.isParam(definition);
            if (param || scope.code.insns.get(definition).op != Op.MOVE) {
                scope.node.enter = place(scope, definition);
            }
        }
        queue.add(new Fact(scope, definition, certain));
    }

    private static Place place(Scope scope, int insn) {
        return new Place(
                scope.code.mth,
                MethodCode.isParam(insn) ? insn : scope.code.insns.get(insn).offset);
    }

    // --- The graph -------------------------------------------------------------------------------

    /** The node of {@code mth}, new or not; null, and a cut in {@code from}, over the limit. */
    private @Nullable Node follow(Node from, MethodNode mth) {
        Node to = node(mth);
        if (to == null) leave(from, Ids.of(mth));
        return to;
    }

    private @Nullable Node node(MethodNode mth) {
        String id = Ids.of(mth);
        Node had = nodes.get(id);
        if (had != null || full()) return had;
        var info = mth.getMethodInfo();
        var types = new ArrayList<String>();
        for (var t : info.getArgumentsTypes()) types.add(TypeGen.signature(t));
        String owner = Ids.of(info.getDeclClass());
        String type = id.substring(id.lastIndexOf(')') + 1);
        // A trace that starts in a library looks into it.
        boolean library =
                LibraryModel.isLibrary(owner)
                        && !(nodes.isEmpty()
                                || sameLibrary(owner, nodes.values().iterator().next()));
        var node =
                new Node(
                        id,
                        new Ref(owner, info.getName(), types, type),
                        mth,
                        null,
                        mth.getAccessFlags().isStatic(),
                        library);
        add(node);
        return node;
    }

    private static boolean sameLibrary(String owner, Node origin) {
        return !origin.library && LibraryModel.isLibrary(origin.ref.owner());
    }

    /** The node of a function whose code is not in the APK. */
    private @Nullable Node outside(Node from, Ref ref, boolean isStatic) {
        Node had = nodes.get(ref.id());
        if (had != null) return had;
        if (full()) {
            leave(from, ref.id());
            return null;
        }
        var node = new Node(ref.id(), ref, null, null, isStatic, true);
        add(node);
        return node;
    }

    /**
     * Whether the function of the project {@code node} is has code to go on in; else it says why.
     */
    private boolean looksInto(Node node) {
        var flags = node.mth.getAccessFlags();
        if (flags.isNative()) cut(node, Cut.NATIVE, 1);
        else if (flags.isAbstract()) cut(node, Cut.NO_IMPLEMENTATION, 1);
        else if (code.of(node.mth).unreadable) cut(node, Cut.UNREADABLE, 1);
        else return true;
        return false;
    }

    private static void cut(Node node, Cut why, int count) {
        node.cuts.merge(why, count, Math::max);
    }

    /** Whether the step under way can add no function. */
    private boolean full() {
        return nodes.size() >= limit || queue == links;
    }

    private void add(Node node) {
        nodes.put(node.id, node);
        for (Step s : leftOut.of(node.id)) {
            leftOut.remove(s);
            links.add(s);
        }
    }

    /** There is no room for the function {@code id}, where the value goes on from {@code from}. */
    private void leave(Node from, String id) {
        leftOut.add(now, from, id);
    }

    private void edge(
            Node from,
            Node to,
            Way way,
            int arg,
            @Nullable FieldNode field,
            boolean certain,
            boolean ahead,
            Place at) {
        Edge e =
                edges.computeIfAbsent(
                        new EdgeKey(from.id, to.id, way, arg, field),
                        k -> new Edge(from, to, way, arg, field));
        e.certain |= certain;
        if (ahead) e.ahead = true;
        else e.behind = true;
        if (e.places.size() < MAX_PLACES && !e.places.contains(at)) e.places.add(at);
    }
}
