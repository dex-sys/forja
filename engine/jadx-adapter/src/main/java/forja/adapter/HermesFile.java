package forja.adapter;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;

/**
 * The functions and strings of a Hermes bytecode file (S3-14), the compiled JavaScript of a React
 * Native app. Its instructions are not read.
 *
 * <p>The file is hostile: every count and offset is checked against its length before anything is
 * allocated or read, nothing recurses, and entries that share their bytes cannot make it decode
 * more than {@link #MAX_CHARS} characters.
 *
 * <p>Little endian: a header of 128 bytes, then, back to back, the function headers (16 bytes each;
 * 12 from version 98), the string kinds, the identifiers' hashes, the string table, the overflow
 * table and the strings' bytes.
 */
record HermesFile(
        int version,
        int functionCount,
        int stringCount,
        List<Function> functions,
        List<Str> strings,
        boolean cut) {

    /** A file over this is not read. */
    static final int MAX_BYTES = 64_000_000;

    static final int MAX_ROWS = 200_000;
    static final int MAX_STRING = 10_000;
    static final int MAX_NAME = 500;

    /** Characters of all the strings together; and, apart, of all the functions' names. */
    static final int MAX_CHARS = 20_000_000;

    /**
     * @param name {@code ""} for an anonymous one, or one whose name is not read
     * @param params without {@code this}; -1 if not read, as {@code size} and {@code offset} are
     */
    record Function(String name, int params, long size, long offset) {}

    record Str(String text, boolean identifier) {}

    private static final long MAGIC = 0x1F1903C103BC1FC6L;
    private static final int HEADER = 128;

    /** Whether a file's first bytes are Hermes's. */
    static boolean isHermes(byte[] head) {
        return head.length >= 8
                && ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN).getLong(0) == MAGIC;
    }

    /** Where each section starts. */
    private record Layout(
            int headerSize,
            long functions,
            long kinds,
            long table,
            long overflow,
            long storage,
            long end) {}

    static HermesFile parse(byte[] bytes, Runnable checkCancelled) {
        if (bytes.length > MAX_BYTES) throw new HermesFormatException("too large to read");
        if (!isHermes(bytes)) throw new HermesFormatException("not a Hermes bytecode file");
        if (bytes.length < HEADER) throw truncated();
        var in = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        int version = in.getInt(8);
        long functionCount = u32(in, 40);
        long kindCount = u32(in, 44);
        long identifierCount = u32(in, 48);
        long stringCount = u32(in, 52);
        long overflowCount = u32(in, 56);
        long storageSize = u32(in, 60);

        boolean small = version >= 98;
        Layout layout = null;
        boolean fits = false;
        for (int headerSize : small ? new int[] {12, 16} : new int[] {16, 12}) {
            long functions = HEADER;
            long kinds = functions + functionCount * headerSize;
            long table = kinds + (kindCount + identifierCount) * 4;
            long overflow = table + stringCount * 4;
            long storage = overflow + overflowCount * 8;
            long end = storage + storageSize;
            if (end > bytes.length) continue;
            fits = true;
            if (addUp(in, kinds, kindCount, stringCount, checkCancelled)) {
                layout = new Layout(headerSize, functions, kinds, table, overflow, storage, end);
                break;
            }
        }
        if (layout == null) {
            if (!fits) throw truncated();
            throw new HermesFormatException("unknown layout (bytecode version " + version + ")");
        }
        return new Reader(in, layout, (int) stringCount, overflowCount, storageSize, checkCancelled)
                .read(version, (int) functionCount, kindCount);
    }

    /** The check of the layout: the string kinds' counts add up to the strings. */
    private static boolean addUp(
            ByteBuffer in, long at, long kinds, long strings, Runnable checkCancelled) {
        long sum = 0;
        for (long i = 0; i < kinds; i++) {
            if ((i & 0xffff) == 0) checkCancelled.run();
            sum += in.getInt((int) (at + i * 4)) & 0x7fffffff;
        }
        return sum == strings;
    }

    private static long u32(ByteBuffer in, long at) {
        return Integer.toUnsignedLong(in.getInt((int) at));
    }

    private static HermesFormatException truncated() {
        return new HermesFormatException("cut short: it says it holds more than it does");
    }

    /** Reads the sections of a layout already checked against the file's length. */
    private static final class Reader {
        private final ByteBuffer in;
        private final Layout layout;
        private final int stringCount;
        private final long overflowCount;
        private final long storageSize;
        private final Runnable checkCancelled;
        private final List<Str> strings = new ArrayList<>();

        /** The strings whose text is not whole in the list. */
        private final BitSet shortened = new BitSet();

        private int nameChars;
        private boolean cut;

        Reader(
                ByteBuffer in,
                Layout layout,
                int stringCount,
                long overflowCount,
                long storageSize,
                Runnable checkCancelled) {
            this.in = in;
            this.layout = layout;
            this.stringCount = stringCount;
            this.overflowCount = overflowCount;
            this.storageSize = storageSize;
            this.checkCancelled = checkCancelled;
        }

        HermesFile read(int version, int functionCount, long kindCount) {
            readStrings(kindCount);
            var functions = new ArrayList<Function>();
            int rows = Math.min(functionCount, MAX_ROWS);
            if (rows < functionCount) cut = true;
            for (int i = 0; i < rows; i++) {
                if ((i & 1023) == 0) checkCancelled.run();
                long at = layout.functions + (long) i * layout.headerSize;
                functions.add(layout.headerSize == 16 ? function16(at) : function12(at));
            }
            return new HermesFile(version, functionCount, stringCount, functions, strings, cut);
        }

        private void readStrings(long kindCount) {
            var identifiers = new BitSet();
            int rows = Math.min(stringCount, MAX_ROWS);
            if (rows < stringCount) cut = true;
            long from = 0;
            for (long i = 0; i < kindCount && from < rows; i++) {
                int kind = in.getInt((int) (layout.kinds + i * 4));
                long to = from + (kind & 0x7fffffff);
                if (kind < 0) identifiers.set((int) from, (int) Math.min(to, rows));
                from = to;
            }
            int chars = 0;
            for (int i = 0; i < rows; i++) {
                if ((i & 1023) == 0) checkCancelled.run();
                String text = string(i, Math.min(MAX_STRING, MAX_CHARS - chars));
                chars += text.length();
                strings.add(new Str(text, identifiers.get(i)));
                if (text.length() < length(i)) shortened.set(i);
            }
        }

        /** The length the table gives a string already read. */
        private long length(int index) {
            long entry = u32(in, layout.table + (long) index * 4);
            long length = entry >>> 24;
            if (length < 255) return length;
            return u32(in, layout.overflow + ((entry >>> 1) & 0x7fffff) * 8 + 4);
        }

        /** The string of that index, its first {@code most} characters. */
        private String string(int index, int most) {
            long entry = u32(in, layout.table + (long) index * 4);
            boolean utf16 = (entry & 1) != 0;
            long offset = (entry >>> 1) & 0x7fffff;
            long length = entry >>> 24;
            if (length == 255) {
                if (offset >= overflowCount) {
                    throw new HermesFormatException("a string points outside the overflow table");
                }
                long at = layout.overflow + offset * 8;
                offset = u32(in, at);
                length = u32(in, at + 4);
            }
            int width = utf16 ? 2 : 1;
            if (offset + length * width > storageSize) {
                throw new HermesFormatException("a string goes past the end of the strings");
            }
            int kept = (int) Math.min(length, most);
            if (kept < length) cut = true;
            return new String(
                    in.array(),
                    (int) (layout.storage + offset),
                    kept * width,
                    utf16 ? StandardCharsets.UTF_16LE : StandardCharsets.ISO_8859_1);
        }

        /** A function's name: the string's first characters, while the names' total allows. */
        private String name(long index) {
            if (index >= stringCount) {
                throw new HermesFormatException("a function's name is not among the strings");
            }
            int most = Math.min(MAX_NAME, MAX_CHARS - nameChars);
            String name;
            if (index < strings.size()
                    && !shortened.get((int) index)
                    && strings.get((int) index).text().length() <= most) {
                name = strings.get((int) index).text(); // shared, not decoded again
            } else {
                name = string((int) index, most);
            }
            nameChars += name.length();
            return name;
        }

        private Function function16(long at) {
            long w0 = u32(in, at);
            long w1 = u32(in, at + 4);
            long w2 = u32(in, at + 8);
            long flags = u32(in, at + 12) >>> 24;
            if ((flags & 0x20) != 0) {
                return large(((w2 & 0x1ffffff) << 16) | (w0 & 0x1ffffff), 0);
            }
            return function(w0 >>> 25, w1 & 0x7fff, w0 & 0x1ffffff, w1 >>> 15);
        }

        private Function function12(long at) {
            long w0 = u32(in, at);
            long flags = u32(in, at + 8) >>> 24;
            // The short form of this layout has not been seen: nothing of it is guessed.
            if ((flags & 0x20) == 0) return new Function("", -1, -1, -1);
            return large(w0, 4);
        }

        /**
         * The long header of a function: offset, params, size and name; in the layout of 12 bytes
         * there is one more field ({@code extra} bytes) before the size.
         */
        private Function large(long at, int extra) {
            if (at + 16 + extra > in.limit()) {
                throw new HermesFormatException("a function's header is outside the file");
            }
            return function(
                    u32(in, at + 4),
                    u32(in, at + 8 + extra),
                    u32(in, at),
                    u32(in, at + 12 + extra));
        }

        private Function function(long params, long size, long offset, long name) {
            // `params` counts `this`.
            int shown = (int) Math.min(Math.max(params - 1, 0), Integer.MAX_VALUE);
            return new Function(name(name), shown, size, offset);
        }
    }
}
