package forja.adapter;

import jadx.api.ICodeCache;
import jadx.api.ICodeInfo;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;
import java.util.function.Supplier;

/**
 * Keeps the most recently used decompiled classes, up to a size budget. jadx's default cache keeps
 * every class forever, so memory would grow with each class the user opens.
 *
 * <p>The weight of a class is the length of its code plus a fixed cost per annotation: a rough but
 * monotonic proxy for its memory. An evicted class is decompiled again when asked for.
 */
final class LruCodeCache implements ICodeCache {

    /** Rough memory of one annotation, in chars of code. */
    private static final int ANNOTATION_WEIGHT = 24;

    private final long budget;
    private final LinkedHashMap<String, Entry> entries = new LinkedHashMap<>(256, 0.75f, true);
    private long weight;

    /** Set on the thread of a search while it decompiles (see {@link #withoutCaching}). */
    private final ThreadLocal<Boolean> passing = new ThreadLocal<>();

    private record Entry(ICodeInfo info, long weight) {}

    LruCodeCache(long budget) {
        this.budget = budget;
    }

    /**
     * Runs {@code decompile} so that it leaves the cache as it is: a search goes through every
     * class (S2-07), which would evict the ones the user has open. It still reads the cache,
     * without counting that as a use.
     */
    <T> T withoutCaching(Supplier<T> decompile) {
        passing.set(true);
        try {
            return decompile.get();
        } finally {
            passing.remove();
        }
    }

    @Override
    public synchronized void add(String clsFullName, ICodeInfo codeInfo) {
        if (passing.get() != null) return;
        long w = weightOf(codeInfo);
        Entry old = entries.put(clsFullName, new Entry(codeInfo, w));
        weight += w - (old == null ? 0 : old.weight());
        // Evict the least recently used, but never the class just added.
        Iterator<Map.Entry<String, Entry>> it = entries.entrySet().iterator();
        while (weight > budget && it.hasNext()) {
            Map.Entry<String, Entry> eldest = it.next();
            if (eldest.getKey().equals(clsFullName)) continue;
            weight -= eldest.getValue().weight();
            it.remove();
        }
    }

    @Override
    public synchronized void remove(String clsFullName) {
        Entry old = entries.remove(clsFullName);
        if (old != null) weight -= old.weight();
    }

    /**
     * A miss must return {@link ICodeInfo#EMPTY}, not {@code null}: jadx only decompiles when it
     * gets {@code EMPTY} back and takes {@code null} for cached code (as its InMemoryCodeCache).
     */
    @Override
    public synchronized ICodeInfo get(String clsFullName) {
        Entry e = passing.get() == null ? entries.get(clsFullName) : peek(clsFullName);
        return e == null ? ICodeInfo.EMPTY : e.info();
    }

    /** The entry without marking it as used: only iterating does not, in access order. */
    private Entry peek(String clsFullName) {
        if (!entries.containsKey(clsFullName)) return null;
        for (var e : entries.entrySet()) {
            if (e.getKey().equals(clsFullName)) return e.getValue();
        }
        return null;
    }

    @Override
    public synchronized String getCode(String clsFullName) {
        Entry e = entries.get(clsFullName);
        return e == null ? null : e.info().getCodeStr();
    }

    @Override
    public synchronized boolean contains(String clsFullName) {
        return entries.containsKey(clsFullName);
    }

    @Override
    public synchronized void close() {
        clear();
    }

    synchronized void clear() {
        entries.clear();
        weight = 0;
    }

    /** The keys whose code {@code wanted} takes; none counts as used. */
    synchronized List<String> keysWhere(Predicate<String> wanted) {
        return entries.entrySet().stream()
                .filter(e -> wanted.test(e.getValue().info().getCodeStr()))
                .map(Map.Entry::getKey)
                .toList();
    }

    synchronized int size() {
        return entries.size();
    }

    private static long weightOf(ICodeInfo info) {
        return info.getCodeStr().length()
                + (long) ANNOTATION_WEIGHT * info.getCodeMetadata().getAsMap().size();
    }
}
