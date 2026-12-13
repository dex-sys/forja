package forja.adapter;

import jadx.api.ICodeCache;
import jadx.api.ICodeInfo;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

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

    private record Entry(ICodeInfo info, long weight) {}

    LruCodeCache(long budget) {
        this.budget = budget;
    }

    @Override
    public synchronized void add(String clsFullName, ICodeInfo codeInfo) {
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
        Entry e = entries.get(clsFullName);
        return e == null ? ICodeInfo.EMPTY : e.info();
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
        entries.clear();
        weight = 0;
    }

    synchronized int size() {
        return entries.size();
    }

    private static long weightOf(ICodeInfo info) {
        return info.getCodeStr().length()
                + (long) ANNOTATION_WEIGHT * info.getCodeMetadata().getAsMap().size();
    }
}
