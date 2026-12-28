package forja.adapter;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Predicate;
import java.util.zip.DataFormatException;
import java.util.zip.Deflater;
import java.util.zip.Inflater;
import org.jetbrains.annotations.Nullable;

/**
 * The code a search decompiled (S2-07), compressed in memory: the next search reads it in
 * milliseconds instead of decompiling the APK again. {@link TextStore} keeps them on disk. Past its
 * budget a class is not kept, and is decompiled again the next time: dropping others for it would
 * only move the cost, as every search goes through all of them.
 *
 * <p>Thread-safe.
 */
final class CodeTexts {

    /** Compressed bytes kept: the code of 30,000 classes takes about 45 MB. */
    private static final long DEFAULT_BUDGET = 128L << 20;

    /** A text as it is kept: its UTF-8 bytes, deflated, and how many they were. */
    record Stored(byte[] data, int length) {}

    private final long budget;
    private final ConcurrentHashMap<String, Stored> texts = new ConcurrentHashMap<>();
    private final AtomicLong bytes = new AtomicLong();

    CodeTexts() {
        this(DEFAULT_BUDGET);
    }

    CodeTexts(long budget) {
        this.budget = budget;
    }

    /** The text kept under {@code key}, or null: also if it came damaged from disk. */
    @Nullable
    String get(String key) {
        Stored s = texts.get(key);
        if (s == null) return null;
        var inflater = new Inflater();
        try {
            inflater.setInput(s.data);
            byte[] out = new byte[s.length];
            int at = 0;
            while (at < out.length) {
                int n = inflater.inflate(out, at, out.length - at);
                if (n == 0) return damaged(key);
                at += n;
            }
            if (inflater.inflate(new byte[1]) != 0 || !inflater.finished()) return damaged(key);
            return new String(out, StandardCharsets.UTF_8);
        } catch (DataFormatException e) {
            return damaged(key);
        } finally {
            inflater.end();
        }
    }

    /** Dropped, for the class to be decompiled again. */
    private @Nullable String damaged(String key) {
        remove(key);
        return null;
    }

    /** What is now kept of it; null if it was already there or there is no room. */
    @Nullable
    Stored put(String key, String text) {
        if (bytes.get() >= budget || texts.containsKey(key)) return null;
        byte[] raw = text.getBytes(StandardCharsets.UTF_8);
        var deflater = new Deflater(Deflater.BEST_SPEED);
        var out = new ByteArrayOutputStream(raw.length / 4 + 64);
        try {
            deflater.setInput(raw);
            deflater.finish();
            byte[] chunk = new byte[8192];
            while (!deflater.finished()) out.write(chunk, 0, deflater.deflate(chunk));
        } finally {
            deflater.end();
        }
        var stored = new Stored(out.toByteArray(), raw.length);
        return put(key, stored) ? stored : null;
    }

    /** Keeps one that comes from disk; false if it was already there or there is no room. */
    boolean put(String key, Stored stored) {
        if (bytes.addAndGet(stored.data.length) > budget
                || texts.putIfAbsent(key, stored) != null) {
            bytes.addAndGet(-stored.data.length);
            return false;
        }
        return true;
    }

    /** The keys whose text {@code wanted} takes. In parallel: each text is inflated to be read. */
    List<String> keysWhere(Predicate<String> wanted) {
        return texts.keySet().parallelStream()
                .filter(key -> {
                    String text = get(key);
                    return text != null && wanted.test(text);
                })
                .toList();
    }

    void remove(String key) {
        Stored old = texts.remove(key);
        if (old != null) bytes.addAndGet(-old.data.length);
    }

    int size() {
        return texts.size();
    }

    void clear() {
        texts.clear();
        bytes.set(0);
    }
}
