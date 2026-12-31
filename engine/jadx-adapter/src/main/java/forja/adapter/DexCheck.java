package forja.adapter;

import jadx.plugins.input.dex.insns.DexInsnInfo;
import java.nio.BufferUnderflowException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;

/**
 * Looks at a DEX before jadx reads it (#240). jadx makes room for as much as the file says there
 * is, and follows what it points to as many times as it does: a DEX of 10 KB could ask for all the
 * memory. What is refused here is refused by Android too, when it verifies a DEX to load it; what
 * Android leaves for later, the instructions, never makes the DEX to be refused.
 */
final class DexCheck {

    /** The DEX is not one that Android would load. */
    static final class BadDexException extends Exception {
        private static final long serialVersionUID = 1L;

        BadDexException(String message) {
            super(message);
        }
    }

    private static final int HEADER = 112;
    private static final int HEADER_V41 = 120;
    private static final int NONE = -1;

    /**
     * Of an array: more than these are not a type (JVMS 4.3.2), and jadx reads each inside the
     * other.
     */
    private static final int MAX_DIMENSIONS = 255;

    private static final int MAX_PARAMETERS = 255;
    private static final int MAX_NESTED = 100;

    /** An instruction that there is not: jadx says so in the code of the method, and goes on. */
    private static final byte UNUSED_OPCODE = 0x3e;

    private static final int FILL_ARRAY_PAYLOAD = 0x0300;
    private static final int PACKED_SWITCH_PAYLOAD = 0x0100;
    private static final int SPARSE_SWITCH_PAYLOAD = 0x0200;

    private final byte[] content;
    private final ByteBuffer in;

    /** What may still be followed: many things of a DEX can point to the same one. */
    private long left;

    private int strings;
    private int stringsOff;
    private int types;
    private int typesOff;
    private int protos;
    private int protosOff;
    private int fields;
    private int fieldsOff;
    private int methods;
    private int methodsOff;
    private int classes;
    private int classesOff;
    private final BitSet codeSeen = new BitSet();

    private DexCheck(byte[] content) {
        this.content = content;
        this.in = ByteBuffer.wrap(content).order(ByteOrder.LITTLE_ENDIAN);
        this.left = 8L * content.length + 1_000_000;
    }

    /**
     * Checks a DEX, or all of a container (v41). An array inside a method that is longer than the
     * method is taken out of {@code content}: jadx would make room for it.
     */
    static void check(byte[] content) throws BadDexException {
        var check = new DexCheck(content);
        try {
            for (int start : starts(content)) check.dex(start);
        } catch (BufferUnderflowException
                | IllegalArgumentException
                | IndexOutOfBoundsException e) {
            throw new BadDexException("it points outside of itself");
        }
    }

    /** Where each DEX of a container begins. As jadx, which goes on for ever with one of size 0. */
    static List<Integer> starts(byte[] content) throws BadDexException {
        if (content.length < HEADER) throw new BadDexException("it is cut short");
        var in = ByteBuffer.wrap(content).order(ByteOrder.LITTLE_ENDIAN);
        var starts = new ArrayList<Integer>();
        starts.add(0);
        if (in.getInt(36) < HEADER_V41 || content.length < HEADER_V41) return starts;
        int limit = Math.min(in.getInt(112), content.length);
        long start = in.getInt(32);
        long before = 0;
        while (start < limit) {
            if (start - before < HEADER) throw new BadDexException("one of its parts is too short");
            if (start + HEADER > content.length) throw new BadDexException("it is cut short");
            starts.add((int) start);
            before = start;
            start += in.getInt((int) start + 32);
        }
        if (start < before) throw new BadDexException("one of its parts is too short");
        return starts;
    }

    /** How many classes a DEX says it has, with those of a container; of one already checked. */
    static long classes(byte[] content) throws BadDexException {
        var in = ByteBuffer.wrap(content).order(ByteOrder.LITTLE_ENDIAN);
        long sum = 0;
        for (int start : starts(content)) sum += in.getInt(start + 96);
        return sum;
    }

    private void dex(int start) throws BadDexException {
        codeSeen.clear();
        in.position(start + 52);
        int map = in.getInt();
        strings = in.getInt();
        stringsOff = in.getInt();
        types = in.getInt();
        typesOff = in.getInt();
        protos = in.getInt();
        protosOff = in.getInt();
        fields = in.getInt();
        fieldsOff = in.getInt();
        methods = in.getInt();
        methodsOff = in.getInt();
        classes = in.getInt();
        classesOff = in.getInt();
        fits(map, 4, 1);
        fits(map + 4, 12, in.getInt(map));
        fits(stringsOff, 4, strings);
        fits(typesOff, 4, types);
        fits(protosOff, 12, protos);
        fits(fieldsOff, 8, fields);
        fits(methodsOff, 8, methods);
        fits(classesOff, 32, classes);
        for (int i = 0; i < strings; i++) string(in.getInt(stringsOff + 4 * i));
        for (int i = 0; i < types; i++) type(in.getInt(typesOff + 4 * i));
        for (int i = 0; i < protos; i++) {
            spend(1);
            within(in.getInt(protosOff + 12 * i + 4), types);
            typeList(in.getInt(protosOff + 12 * i + 8), MAX_PARAMETERS);
        }
        for (int i = 0; i < fields; i++) member(fieldsOff + 8 * i, types);
        for (int i = 0; i < methods; i++) member(methodsOff + 8 * i, protos);
        var seen = new BitSet();
        for (int i = 0; i < classes; i++) {
            spend(1);
            int at = classesOff + 32 * i;
            int type = in.getInt(at);
            within(type, types);
            if (seen.get(type)) throw new BadDexException("it has the same class twice");
            seen.set(type);
            clazz(at);
        }
    }

    private void clazz(int at) throws BadDexException {
        int parent = in.getInt(at + 8);
        if (parent != NONE) within(parent, types);
        typeList(in.getInt(at + 12), 0xffff);
        int source = in.getInt(at + 16);
        if (source != NONE) within(source, strings);
        annotations(in.getInt(at + 20));
        int data = in.getInt(at + 24);
        if (data != 0) members(data);
        int values = in.getInt(at + 28);
        if (values != 0) {
            in.position(values);
            array(0);
        }
    }

    private void members(int off) throws BadDexException {
        in.position(off);
        long[] counts = new long[4];
        for (int i = 0; i < 4; i++) counts[i] = count(i < 2 ? 2 : 3);
        for (int kind = 0; kind < 4; kind++) {
            long index = 0;
            for (long i = 0; i < counts[kind]; i++) {
                spend(4);
                index += uleb();
                within(index, kind < 2 ? fields : methods);
                uleb();
                if (kind < 2) continue;
                long code = uleb();
                if (code == 0) continue;
                int back = in.position();
                code(code);
                in.position(back);
            }
        }
    }

    private void code(long at) throws BadDexException {
        fits(at, 16, 1);
        int off = (int) at;
        if (codeSeen.get(off)) return;
        codeSeen.set(off);
        int tries = in.getShort(off + 6) & 0xffff;
        int units = in.getInt(off + 12);
        fits(at + 16, 2, units);
        spend(16L + units + tries);
        instructions(off + 16, units);
        if (tries == 0) return;
        long triesOff = at + 16 + 2L * units + (units % 2 == 1 ? 2 : 0);
        fits(triesOff, 8, tries);
        in.position((int) (triesOff + 8L * tries));
        long handlers = count(1);
        for (long i = 0; i < handlers; i++) {
            spend(1);
            long size = sleb();
            long caught = Math.abs(size);
            room(caught, 2);
            for (long h = 0; h < caught; h++) {
                spend(2);
                within(uleb(), types);
                uleb();
            }
            if (size <= 0) uleb();
        }
    }

    /**
     * Only the lengths matter: walked as jadx does. The code of a packed app may be anything until
     * it runs, so what is wrong there is not a reason to refuse the DEX.
     */
    private void instructions(int start, int units) {
        long i = 0;
        while (i < units) {
            int at = start + (int) (2 * i);
            int unit = in.getShort(at) & 0xffff;
            long length =
                    switch (unit) {
                        case PACKED_SWITCH_PAYLOAD ->
                                i + 1 < units ? 4 + 2L * (in.getShort(at + 2) & 0xffff) : 1;
                        case SPARSE_SWITCH_PAYLOAD ->
                                i + 1 < units ? 2 + 4L * (in.getShort(at + 2) & 0xffff) : 1;
                        case FILL_ARRAY_PAYLOAD -> {
                            long each = i + 3 < units ? in.getShort(at + 2) & 0xffff : 0;
                            long size = i + 3 < units ? in.getInt(at + 4) : -1;
                            long needed = 4 + (size * each + 1) / 2;
                            if (size >= 0 && i + needed <= units && (each > 0 || size == 0)) {
                                yield needed;
                            }
                            content[at] = UNUSED_OPCODE;
                            yield 1;
                        }
                        default -> {
                            DexInsnInfo known = DexInsnInfo.get(unit);
                            yield known == null ? 1 : known.getFormat().getLength();
                        }
                    };
            i += length;
        }
    }

    private void annotations(int off) throws BadDexException {
        if (off == 0) return;
        fits(off, 16, 1);
        int own = in.getInt(off);
        long[] counts = {in.getInt(off + 4), in.getInt(off + 8), in.getInt(off + 12)};
        for (long n : counts) fits(off, 8, n);
        annotationSet(own);
        long at = off + 16L;
        for (int kind = 0; kind < 3; kind++) {
            for (long i = 0; i < counts[kind]; i++, at += 8) {
                spend(1);
                fits(at, 8, 1);
                within(in.getInt((int) at), kind == 0 ? fields : methods);
                int to = in.getInt((int) at + 4);
                if (kind < 2) {
                    annotationSet(to);
                    continue;
                }
                if (to == 0) continue;
                fits(to, 4, 1);
                int sets = in.getInt(to);
                fits(to + 4L, 4, sets);
                spend(1);
                for (int s = 0; s < sets; s++) annotationSet(in.getInt(to + 4 + 4 * s));
            }
        }
    }

    private void annotationSet(int off) throws BadDexException {
        spend(1);
        if (off == 0) return;
        fits(off, 4, 1);
        int size = in.getInt(off);
        fits(off + 4L, 4, size);
        for (int i = 0; i < size; i++) {
            in.position(in.getInt(off + 4 + 4 * i));
            in.get(); // who sees it
            annotation(0);
        }
    }

    private void annotation(int depth) throws BadDexException {
        within(uleb(), types);
        long size = count(2);
        for (long i = 0; i < size; i++) {
            within(uleb(), strings);
            value(depth + 1);
        }
    }

    private void array(int depth) throws BadDexException {
        long size = count(1);
        for (long i = 0; i < size; i++) value(depth + 1);
    }

    private void value(int depth) throws BadDexException {
        if (depth > MAX_NESTED) throw new BadDexException("its values are too deep");
        spend(1);
        int head = in.get() & 0xff;
        int bytes = (head >> 5) + 1;
        switch (head & 0x1f) {
            case 0x1c -> array(depth);
            case 0x1d -> annotation(depth);
            case 0x1e, 0x1f -> {} // null and booleans: in the head
            case 0x15 -> within(number(bytes), protos);
            case 0x17 -> within(number(bytes), strings);
            case 0x18 -> within(number(bytes), types);
            case 0x19, 0x1b -> within(number(bytes), fields);
            case 0x1a -> within(number(bytes), methods);
            default -> number(bytes);
        }
    }

    private long number(int bytes) {
        long n = 0;
        for (int i = 0; i < bytes; i++) n |= (in.get() & 0xffL) << (8 * i);
        return n;
    }

    private void string(int off) throws BadDexException {
        in.position(off);
        long said = uleb();
        int start = in.position();
        int end = start;
        while (content[end] != 0) end++;
        spend(end - start + 1L);
        // Who writes the smali makes room for the length that it says.
        if (said > end - start) throw new BadDexException("one of its texts is not as long");
    }

    private void type(int string) throws BadDexException {
        spend(1);
        within(string, strings);
        in.position(in.getInt(stringsOff + 4 * string));
        uleb();
        int start = in.position();
        int i = start;
        while (content[i] == '[') i++;
        if (i - start > MAX_DIMENSIONS) throw new BadDexException("one of its types is too deep");
    }

    private void member(int at, int kinds) throws BadDexException {
        spend(1);
        within(in.getShort(at) & 0xffff, types);
        within(in.getShort(at + 2) & 0xffff, kinds);
        within(in.getInt(at + 4), strings);
    }

    private void typeList(int off, int most) throws BadDexException {
        if (off == 0) return;
        fits(off, 4, 1);
        int size = in.getInt(off);
        if (size > most) throw new BadDexException("it says that there is more than fits");
        fits(off + 4L, 2, size);
        spend(size);
        for (int i = 0; i < size; i++) within(in.getShort(off + 4 + 2 * i) & 0xffff, types);
    }

    /** How many there are, each of {@code bytes} or more. */
    private long count(int bytes) throws BadDexException {
        long n = uleb();
        room(n, bytes);
        return n;
    }

    private void room(long n, int bytes) throws BadDexException {
        if (n * bytes > in.remaining()) {
            throw new BadDexException("it says that there is more than fits");
        }
    }

    private void fits(long off, int each, long n) throws BadDexException {
        if (n == 0) return;
        if (off < 0 || n < 0 || off + each * n > content.length) {
            throw new BadDexException("it says that there is more than fits");
        }
    }

    private static void within(long index, int size) throws BadDexException {
        if (index < 0 || index >= size) throw new BadDexException("it names what it does not have");
    }

    private void spend(long n) throws BadDexException {
        left -= n;
        if (left < 0) throw new BadDexException("it repeats itself too many times");
    }

    private long uleb() {
        long n = 0;
        for (int shift = 0; shift < 35; shift += 7) {
            int b = in.get();
            n |= (b & 0x7fL) << shift;
            if (b >= 0) break;
        }
        return n & 0xffffffffL;
    }

    private long sleb() {
        long n = 0;
        int shift = 0;
        while (shift < 35) {
            int b = in.get();
            n |= (b & 0x7fL) << shift;
            shift += 7;
            if (b >= 0) {
                if ((b & 0x40) != 0) n |= -1L << shift;
                break;
            }
        }
        return n;
    }
}
