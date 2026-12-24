package forja.adapter;

import forja.adapter.DataTrace.Cut;
import forja.adapter.DataTrace.Place;
import forja.adapter.MethodCode.Insn;
import forja.adapter.MethodCode.Op;
import forja.adapter.MethodCode.Ref;
import forja.protocol.NodeIds;
import forja.protocol.TraceEdge;
import forja.protocol.TraceNode;
import forja.protocol.TracePlaceResult;
import forja.protocol.TracePoint;
import forja.protocol.TraceResult;
import forja.protocol.UsagePlace;
import jadx.api.ICodeInfo;
import jadx.core.dex.info.ClassInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import org.jetbrains.annotations.Nullable;

/**
 * The traces of a project (S3-16): from a place in the Java to the value there, its graph as the
 * app gets it, and from a place in the graph back to the code.
 *
 * <p>One trace at a time: they share what was read of the code. {@link #place} may decompile a
 * class, so it does not wait for them, nor they for it.
 */
final class Traces {

    /** Traces kept to go on with: a tab each. Past this, the one used longest ago goes. */
    static final int KEPT = 32;

    /** An answer comes after about this long, with what it has found. */
    private static final long SLICE_NANOS = TimeUnit.MILLISECONDS.toNanos(250);

    /**
     * The number of the next trace, of whatever project. The first is any, too: the app may still
     * have, and close, the ones of a project it opened before, or of an engine that died.
     */
    private static final AtomicInteger NEXT =
            new AtomicInteger(ThreadLocalRandom.current().nextInt(1, 1 << 30));

    private final RootNode root;
    private final Function<ClassNode, ICodeInfo> codeOf;
    private final Function<ClassNode, String> smaliOf;

    private @Nullable TraceCode code; // guarded by this, like the traces
    private final Map<Integer, DataTrace> traces =
            new LinkedHashMap<>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<Integer, DataTrace> eldest) {
                    return size() > KEPT;
                }
            };

    /**
     * @param codeOf the Java of a top-level class
     * @param smaliOf its smali
     */
    Traces(
            RootNode root,
            Function<ClassNode, ICodeInfo> codeOf,
            Function<ClassNode, String> smaliOf) {
        this.root = root;
        this.codeOf = codeOf;
        this.smaliOf = smaliOf;
    }

    /**
     * Starts a trace of what the code of {@code top} names at {@code start}, and follows it for a
     * while.
     *
     * @throws UnknownTraceException if it is not a value, or the bytecode does not tell which
     */
    TraceResult start(
            ClassNode top, @Nullable String nodeId, int start, int limit, Runnable checkCancelled) {
        // Out of the lock: it may decompile the class.
        ICodeInfo info = codeOf.apply(top);
        synchronized (this) {
            TraceCode in = code();
            DataTrace trace = trace(in, info, nodeId, start, limit);
            int id = NEXT.getAndIncrement();
            traces.put(id, trace);
            return follow(id, trace, checkCancelled);
        }
    }

    private static DataTrace trace(
            TraceCode in, ICodeInfo info, @Nullable String nodeId, int start, int limit) {
        if (nodeId != null && nodeId.contains("->") && !nodeId.contains("(")) {
            FieldNode fld = in.field(refOfField(nodeId));
            if (fld == null) throw new UnknownTraceException("Not a field of the APK: " + nodeId);
            return DataTrace.of(in, fld, limit);
        }
        var places = new TracePlaces(info, in::real);
        TracePlaces.Value value =
                nodeId != null && nodeId.startsWith(NodeIds.LOCAL_PREFIX)
                        ? places.variable(declaration(nodeId), in::of)
                        : places.call(start, in::of);
        if (value == null) {
            throw new UnknownTraceException("The bytecode does not tell which value this is.");
        }
        return DataTrace.of(in, value.mth(), value.definitions(), limit);
    }

    private static Ref refOfField(String nodeId) {
        int arrow = nodeId.indexOf("->");
        int colon = nodeId.indexOf(':', arrow);
        if (colon < 0) throw new UnknownTraceException("Not a value: " + nodeId);
        return new Ref(
                nodeId.substring(0, arrow),
                nodeId.substring(arrow + 2, colon),
                null,
                nodeId.substring(colon + 1));
    }

    private static int declaration(String nodeId) {
        try {
            return Integer.parseInt(nodeId.substring(NodeIds.LOCAL_PREFIX.length()));
        } catch (NumberFormatException e) {
            throw new UnknownTraceException("Not a variable: " + nodeId);
        }
    }

    /**
     * Goes on with a trace for a while.
     *
     * @throws UnknownTraceException if it was closed
     */
    synchronized TraceResult more(int id, Runnable checkCancelled) {
        DataTrace trace = traces.get(id);
        if (trace == null) throw new UnknownTraceException("That trace is no longer open.");
        return follow(id, trace, checkCancelled);
    }

    /**
     * Follows for a while what was left out for lack of room.
     *
     * @param from the node to go on from; null for all
     * @param more how many functions more it may have, up to {@code most} in all
     * @throws UnknownTraceException if it was closed
     */
    synchronized TraceResult expand(
            int id, @Nullable String from, int more, int most, Runnable checkCancelled) {
        DataTrace trace = traces.get(id);
        if (trace == null) throw new UnknownTraceException("That trace is no longer open.");
        trace.expand(from, more, most);
        return follow(id, trace, checkCancelled);
    }

    synchronized void close(int id) {
        traces.remove(id);
    }

    private TraceCode code() {
        if (code == null) {
            var hierarchy = new TraceCode.Hierarchy(root);
            code = new TraceCode(hierarchy, new TraceCode.OutsideCalls(hierarchy));
        }
        return code;
    }

    private static TraceResult follow(int id, DataTrace trace, Runnable checkCancelled) {
        trace.run(SLICE_NANOS, checkCancelled);
        var index = new HashMap<DataTrace.Node, Integer>();
        var nodes = new ArrayList<TraceNode>();
        for (DataTrace.Node n : trace.nodes()) {
            index.put(n, nodes.size());
            nodes.add(node(n));
        }
        var edges = new ArrayList<TraceEdge>();
        for (DataTrace.Edge e : trace.edges()) {
            edges.add(
                    new TraceEdge(
                            index.get(e.from),
                            index.get(e.to),
                            way(e.way),
                            argument(e),
                            e.field == null ? null : e.field.getAlias(),
                            e.certain,
                            e.ahead,
                            e.behind,
                            e.places.stream().map(Traces::point).toList()));
        }
        return new TraceResult(id, nodes, edges, trace.done(), trace.limit());
    }

    // --- For the app -----------------------------------------------------------------------------

    private static TraceNode node(DataTrace.Node n) {
        List<TraceNode.Cut> cuts =
                n.cuts.entrySet().stream()
                        .map(e -> new TraceNode.Cut(why(e.getKey()), e.getValue()))
                        .toList();
        TracePoint enter = n.enter == null ? null : point(n.enter);
        if (n.field != null) {
            ClassInfo cls = n.field.getFieldInfo().getDeclClass();
            return new TraceNode(
                    n.id,
                    TraceNode.FIELD,
                    n.field.getAlias(),
                    cls.getAliasNameWithoutPackage(),
                    cls.getAliasPkg(),
                    null,
                    false,
                    n.origin,
                    enter,
                    cuts);
        }
        if (n.mth != null) {
            var info = n.mth.getMethodInfo();
            ClassInfo cls = info.getDeclClass();
            String kind = kind(info.getName());
            return new TraceNode(
                    n.id,
                    kind,
                    kind.equals(TraceNode.CONSTRUCTOR) ? cls.getAliasShortName() : info.getAlias(),
                    cls.getAliasNameWithoutPackage(),
                    cls.getAliasPkg(),
                    SymbolIndex.parameters(info.getArgumentsTypes()),
                    n.library,
                    n.origin,
                    enter,
                    cuts);
        }
        // Not in the APK: its name is all there is.
        String type = n.ref.owner().replace('/', '.');
        String full = type.startsWith("L") ? type.substring(1, type.length() - 1) : type;
        int dot = full.lastIndexOf('.');
        String owner = full.substring(dot + 1).replace('$', '.');
        String kind = kind(n.ref.name());
        return new TraceNode(
                n.id,
                kind,
                kind.equals(TraceNode.CONSTRUCTOR)
                        ? owner.substring(owner.lastIndexOf('.') + 1)
                        : n.ref.name(),
                owner,
                dot < 0 ? "" : full.substring(0, dot),
                SymbolIndex.parameters(n.ref.args().stream().map(ArgType::parse).toList()),
                true,
                n.origin,
                null,
                cuts);
    }

    private static String kind(String name) {
        return switch (name) {
            case "<init>" -> TraceNode.CONSTRUCTOR;
            case "<clinit>" -> TraceNode.INITIALIZER;
            default -> TraceNode.METHOD;
        };
    }

    private static String way(DataTrace.Way way) {
        return switch (way) {
            case ARGUMENT -> TraceEdge.ARGUMENT;
            case RETURN -> TraceEdge.RETURN;
            case FIELD -> TraceEdge.FIELD;
        };
    }

    /** From 1, as people count them: in the bytecode, an object's method has it as argument 0. */
    private static int argument(DataTrace.Edge e) {
        if (e.way != DataTrace.Way.ARGUMENT) return -1;
        return e.to.isStatic ? e.arg + 1 : e.arg;
    }

    private static String why(Cut cut) {
        return switch (cut) {
            case LIMIT -> "limit";
            case MANY_TARGETS -> "manyTargets";
            case MANY_USERS -> "manyUsers";
            case NATIVE -> "native";
            case UNREADABLE -> "unreadable";
            case NO_IMPLEMENTATION -> "noImplementation";
            case NO_CALLERS -> "noCallers";
            case OUTSIDE_CALLER -> "outsideCaller";
            case REFLECTION -> "reflection";
            case DYNAMIC -> "dynamic";
            case THROWN -> "thrown";
            case OUTSIDE_FIELD -> "outsideField";
            case NEVER_WRITTEN -> "neverWritten";
        };
    }

    private static TracePoint point(Place p) {
        return new TracePoint(Ids.of(p.mth()), p.offset());
    }

    // --- Back to the code ------------------------------------------------------------------------

    /**
     * Where the code shows {@code point}: in the Java, or in the smali if jadx leaves the function
     * out of it (a lambda written where it is used, a class it could not decompile).
     */
    TracePlaceResult place(TracePoint point) {
        MethodNode mth = method(point.methodId());
        ClassNode top = mth.getParentClass().getTopParentClass();
        var in = new MethodCode(mth);
        var place = new Place(mth, point.offset());
        ICodeInfo info = codeOf.apply(top);
        // Its own reader of bridges: the shared one belongs to the traces.
        var bridges = new TraceCode.Bridges(MethodCode::new);
        int at = new TracePlaces(info, bridges::real).find(place, in);
        String text = info.getCodeStr();
        if (at >= 0) {
            var odd = CodeNames.lazily(text);
            int end = Math.max(at, Annotations.identEnd(text, at));
            return new TracePlaceResult(
                    Ids.of(top),
                    TracePlaceResult.JAVA,
                    Usages.place(text, Usages.lineStarts(text), at, end, odd));
        }
        return new TracePlaceResult(
                Ids.of(top), TracePlaceResult.SMALI, inSmali(smaliOf.apply(top), mth, place, in));
    }

    private MethodNode method(String id) {
        int arrow = id == null ? -1 : id.indexOf("->");
        if (arrow < 2) throw new UnknownNodeException(String.valueOf(id));
        // Any class, the ones jadx writes inside others too: the tree does not have those.
        ClassNode cls = root.resolveRawClass(id.substring(1, arrow - 1).replace('/', '.'));
        MethodNode mth = cls == null ? null : cls.searchMethodByShortId(id.substring(arrow + 2));
        if (mth == null) throw new UnknownNodeException(id);
        return mth;
    }

    /**
     * The smali has no addresses: a call or a field's use is found by its name, counting the ones
     * before it in the method; anything else shows the method.
     */
    static UsagePlace inSmali(String smali, MethodNode mth, Place place, MethodCode in) {
        String shortId = mth.getMethodInfo().getShortId();
        int[] body = smaliMethod(smali, Ids.of(mth.getParentClass()), shortId);
        int[] lines = Usages.lineStarts(smali);
        if (body == null) return Usages.place(smali, lines, 0, 0, null);
        int at = place.offset() < 0 ? -1 : in.at(place.offset());
        Insn insn = at < 0 ? null : in.insns.get(at);
        if (insn != null && insn.ref != null) {
            String name = insn.ref.id();
            int nth = 0;
            for (int i = 0; i < at; i++) {
                Insn o = in.insns.get(i);
                if (sameKind(o.op, insn.op) && o.ref != null && o.ref.id().equals(name)) nth++;
            }
            int found = body[0];
            for (int i = 0; i <= nth && found >= 0; i++) {
                found = smali.indexOf(name, i == 0 ? found : found + name.length());
            }
            if (found >= 0 && found < body[1]) {
                int start = found + name.indexOf("->") + 2;
                int end = start + insn.ref.name().length();
                return Usages.place(smali, lines, start, end, null);
            }
        }
        int start = smali.indexOf(shortId, body[0]);
        return Usages.place(smali, lines, start, start + mth.getName().length(), null);
    }

    /** Reads and writes of a field are written the same way, and so counted together. */
    private static boolean sameKind(Op a, Op b) {
        return (a == Op.INVOKE) == (b == Op.INVOKE);
    }

    /** Where the method starts and ends; null if it is not there. */
    private static int @Nullable [] smaliMethod(String smali, String classId, String shortId) {
        int cls = 0;
        // A class inside the top one comes after its own header.
        for (int i = smali.indexOf(".class "); i >= 0; i = smali.indexOf("\n.class ", i + 1)) {
            int end = smali.indexOf('\n', i + 1);
            if (smali.substring(i, end < 0 ? smali.length() : end).endsWith(" " + classId)) cls = i;
        }
        for (int i = smali.indexOf("\n.method ", cls); i >= 0; ) {
            int end = smali.indexOf('\n', i + 1);
            int close = smali.indexOf("\n.end method", i);
            if (end < 0) return null;
            if (smali.substring(i, end).endsWith(" " + shortId)) {
                return new int[] {i, close < 0 ? smali.length() : close};
            }
            i = smali.indexOf("\n.method ", end);
        }
        return null;
    }
}
