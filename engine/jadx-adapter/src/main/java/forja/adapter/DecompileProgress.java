package forja.adapter;

import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.ProcessState;
import jadx.core.dex.visitors.AbstractVisitor;
import jadx.core.dex.visitors.IDexTreeVisitor;
import jadx.plugins.input.dex.sections.DexCodeReader;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * How far jadx is with a class (#263). It does not say, so it is counted: the classes that this one
 * uses, which jadx goes through before, by how much code they have; and then its passes over the
 * class itself. It is read from another thread, and what decompiles never waits for it.
 */
public final class DecompileProgress {

    /** All of the passes done, and the code to be written. */
    private static final double PASSED = 0.82;

    /**
     * After which of jadx's passes it is looked at, and how much of the class is done by then, of
     * 1: the slow ones. Measured with the 16 largest classes of each of two APKs. What is left is
     * to write the code.
     */
    static final Map<String, Double> DONE_AFTER =
            Map.ofEntries(
                    Map.entry("BlockProcessor", 0.08),
                    Map.entry("SSATransform", 0.12),
                    Map.entry("ConstructorVisitor", 0.18),
                    Map.entry("MarkFinallyVisitor", 0.24),
                    Map.entry("ConstInlineVisitor", 0.33),
                    Map.entry("TypeInferenceVisitor", 0.43),
                    Map.entry("FixTypesVisitor", 0.48),
                    Map.entry("ReplaceNewArray", 0.6),
                    Map.entry("RegionMakerVisitor", 0.71),
                    Map.entry("MethodInvokeVisitor", 0.78),
                    Map.entry("PrepareForCodeGen", PASSED));

    /** A class takes about twice as long as one of the same size that is only used by it. */
    private static final int ITSELF = 2;

    /** What a method weighs besides its code, in units of code of the DEX (two bytes). */
    private static final int METHOD = 20;

    /** A class being watched, by one or by several that asked for it: jadx does it once for all. */
    private static final class Seen {
        /** Only within the map's {@code compute}. */
        private int watches;

        private volatile double done;
    }

    private final Map<ClassNode, Seen> seen = new ConcurrentHashMap<>();

    /** Before anything is decompiled. */
    DecompileProgress(List<IDexTreeVisitor> passes) {
        for (var it = passes.listIterator(); it.hasNext(); ) {
            Double after = DONE_AFTER.get(it.next().getName());
            if (after != null) it.add(new Mark(after));
        }
    }

    private final class Mark extends AbstractVisitor {
        private final double after;

        Mark(double after) {
            this.after = after;
        }

        @Override
        public boolean visit(ClassNode cls) {
            // Of almost every class nobody asks.
            Seen one = seen.isEmpty() ? null : seen.get(cls);
            if (one != null) one.done = after;
            return false;
        }

        @Override
        public String getName() {
            return "ForjaDoneSoFar";
        }
    }

    Watch watch(ClassNode top) {
        return new Watch(top);
    }

    /** Of one class, from before it is asked for until it is there. For one thread. */
    public final class Watch implements AutoCloseable {
        private final ClassNode top;
        private final Seen itsOwn;
        private Map<ClassNode, Long> before;
        private long all;
        private long itself;

        private Watch(ClassNode top) {
            this.top = top;
            this.itsOwn =
                    seen.compute(
                            top,
                            (cls, there) -> {
                                // One that another class uses may have been gone through for it.
                                Seen one = there == null ? new Seen() : there;
                                if (there == null && isDone(cls)) one.done = PASSED;
                                one.watches++;
                                return one;
                            });
        }

        /** From 0 to 1. */
        public double whole() {
            if (before == null) weigh();
            long sum = 0;
            for (var one : before.entrySet()) {
                if (isDone(one.getKey())) sum += one.getValue();
            }
            return (sum + itself * itsOwn.done) / all;
        }

        /** Not when it begins: most classes are there before anybody asks how far they are. */
        private void weigh() {
            var left = new HashMap<ClassNode, Long>();
            for (ClassNode cls : new ArrayList<>(top.getDependencies())) {
                if (!isDone(cls)) left.put(cls, weightOf(cls));
            }
            itself = ITSELF * weightOf(top);
            all = itself + left.values().stream().mapToLong(w -> w).sum();
            before = left;
        }

        private static boolean isDone(ClassNode cls) {
            return cls.getState() == ProcessState.PROCESS_COMPLETE;
        }

        @Override
        public void close() {
            seen.computeIfPresent(top, (cls, one) -> --one.watches == 0 ? null : one);
        }
    }

    private static long weightOf(ClassNode cls) {
        long weight = METHOD;
        for (MethodNode mth : cls.getMethods()) {
            weight += METHOD;
            // A copy: the reader has a position, and jadx may be reading with it. That of a .class
            // gives itself as its copy, so of those only the methods count.
            if (mth.getCodeReader() instanceof DexCodeReader code) {
                weight += Math.max(0, code.copy().getUnitsCount());
            }
        }
        for (ClassNode inner : cls.getInnerClasses()) weight += weightOf(inner);
        return weight;
    }
}
