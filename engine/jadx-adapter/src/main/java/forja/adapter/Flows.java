package forja.adapter;

import forja.protocol.FlowBlock;
import forja.protocol.FlowLine;
import forja.protocol.MethodCfgResult;
import forja.protocol.TracePlaceResult;
import jadx.api.ICodeInfo;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.function.Function;

/**
 * The flow graphs of a project (S2-16): the blocks of {@link MethodFlow} with their code, and the
 * last ones asked for, which the app asks again as the user switches between tabs.
 */
final class Flows {

    static final int KEPT = 32;

    private record Key(String methodId, String view) {}

    private final Function<ClassNode, ICodeInfo> codeOf;
    private final Function<ClassNode, String> smaliOf;
    private final Map<Key, MethodCfgResult> kept = // guarded by itself
            new LinkedHashMap<>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<Key, MethodCfgResult> eldest) {
                    return size() > KEPT;
                }
            };

    /**
     * @param codeOf the Java of a top-level class
     * @param smaliOf its smali
     */
    Flows(Function<ClassNode, ICodeInfo> codeOf, Function<ClassNode, String> smaliOf) {
        this.codeOf = codeOf;
        this.smaliOf = smaliOf;
    }

    MethodCfgResult of(ClassNode top, MethodNode mth, String view, Runnable checkCancelled) {
        var key = new Key(Ids.of(mth), view);
        synchronized (kept) {
            MethodCfgResult had = kept.get(key);
            if (had != null) return had;
        }
        checkCancelled.run();
        MethodCfgResult out = build(top, mth, view, checkCancelled);
        synchronized (kept) {
            kept.put(key, out);
        }
        return out;
    }

    void clear() {
        synchronized (kept) {
            kept.clear();
        }
    }

    private MethodCfgResult build(
            ClassNode top, MethodNode mth, String view, Runnable checkCancelled) {
        MethodFlow flow = MethodFlow.of(mth);
        List<FlowText.SmaliInsn> smali =
                FlowText.smali(
                        smaliOf.apply(top),
                        Ids.of(mth.getMethodInfo().getDeclClass()),
                        mth.getMethodInfo().getShortId());
        if (!matches(smali, flow)) throw new NoCodeException(MethodFlow.UNREADABLE);
        checkCancelled.run();
        ICodeInfo info = view.equals(TracePlaceResult.JAVA) ? codeOf.apply(top) : null;
        List<List<FlowLine>> java = info == null ? List.of() : java(info, mth, flow);
        checkCancelled.run();
        var blocks = new ArrayList<FlowBlock>(flow.blocks.size());
        for (int b = 0; b < flow.blocks.size(); b++) {
            MethodFlow.Block block = flow.blocks.get(b);
            List<FlowLine> lines = java.isEmpty() ? List.of() : java.get(b);
            if (lines.isEmpty()) {
                var own = new ArrayList<FlowLine>();
                for (int i : block.insns()) own.addAll(smali.get(i).lines());
                lines = own;
            }
            int more = Math.max(0, lines.size() - MethodFlow.MAX_LINES);
            blocks.add(
                    new FlowBlock(
                            block.offset(),
                            List.copyOf(lines.subList(0, lines.size() - more)),
                            more,
                            block.exit()));
        }
        String code = info == null ? null : info.getCodeStr();
        var edges = FlowConditions.of(blocks, flow.edges, flow.left > 0, code);
        return new MethodCfgResult(Ids.of(mth), view, Ids.of(top), blocks, edges, flow.left);
    }

    /** Whether the smali lists the instructions jadx reads, one by one. */
    private static boolean matches(List<FlowText.SmaliInsn> smali, MethodFlow flow) {
        if (smali == null || smali.size() != flow.offsets.length) return false;
        for (int i = 0; i < smali.size(); i++) {
            if (smali.get(i).payload() != flow.payloads.get(i)) return false;
        }
        return true;
    }

    /** The lines of Java of each block, by position: none for a block with no Java of its own. */
    private static List<List<FlowLine>> java(ICodeInfo info, MethodNode mth, MethodFlow flow) {
        var bridges = new TraceCode.Bridges(MethodCode::new);
        Map<Integer, List<FlowLine>> marked = FlowText.java(info, mth, bridges::real);
        var out = new ArrayList<List<FlowLine>>(flow.blocks.size());
        for (MethodFlow.Block block : flow.blocks) {
            // A line with several addresses of one block is there once.
            var lines = new TreeSet<FlowLine>(Comparator.comparingInt(FlowLine::start));
            for (int i : block.insns()) {
                lines.addAll(marked.getOrDefault(flow.offsets[i], List.of()));
            }
            out.add(List.copyOf(lines));
        }
        return out;
    }
}
