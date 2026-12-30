package forja.adapter;

import jadx.core.xmlgen.ParserStream;
import java.io.EOFException;
import java.io.IOException;
import org.jetbrains.annotations.Nullable;

/**
 * The stream of jadx's parsers of binary resources, once it has begun (#240). They make room for as
 * many things as the file says there are, and go on reading after its end: here what is said has to
 * fit in what is left of the file. The places where a count is read are known by what is read
 * before it, since the parsers say nothing: the contract tests notice if jadx changes them.
 */
final class BoundedStream extends ParserStream {
    private static final int RESOURCE_MAP = 0x180;

    private final ParserStream in;
    private final long size;

    /** For the values of a table; null for an XML. */
    private final ResourceDecoder.@Nullable Budget values;

    /** What was read last, as the sizes in bits: `16 16 32` is 0x161632. */
    private long read;

    private int last;
    private int beforeLast;

    /** Since the start of the chunk of a type: how many things were read; -1 out of one. */
    private int inType = -1;

    /** Where that chunk ends: what comes after it has no entries. */
    private long typeEnd;

    /** Since the start of an entry of a type: how many things were read; -1 out of one. */
    private int inEntry = -1;

    BoundedStream(ParserStream in, long size, ResourceDecoder.@Nullable Budget values) {
        super(in);
        this.in = in;
        this.size = size;
        this.values = values;
    }

    private void fits(long bytes) throws IOException {
        if (bytes > size - in.getPos())
            throw new EOFException("It says that there is more than fits");
    }

    private void note(int bits, int value) {
        read = (read << 8 | bits) & 0xffffffffffL;
        beforeLast = last;
        last = value;
        if (inType >= 0) inType++;
        if (inEntry >= 0) inEntry++;
    }

    @Override
    public long getPos() {
        return in.getPos();
    }

    @Override
    public int readInt8() throws IOException {
        fits(1);
        int v = in.readInt8();
        note(0x08, v);
        return v;
    }

    @Override
    public int readInt16() throws IOException {
        fits(2);
        int v = in.readInt16();
        note(0x16, v);
        return v;
    }

    @Override
    public int readInt32() throws IOException {
        fits(4);
        boolean map = beforeLast == RESOURCE_MAP && last == 8 && (read & 0xffff) == 0x1616;
        int v = in.readInt32();
        note(0x32, v);
        if (values == null) {
            if (map) fits(v - 8L);
            return v;
        }
        // The chunk of a type: its number, flags, 0, how many entries, where, size of the config.
        if (inType == 4) fits(2L * Math.max(0, v));
        else if (inType == 6) {
            fits(v - 4L);
            inType = -1;
        }
        // A value with parts: its size, flags, name, parent and how many.
        else if (inEntry == 5 && read == 0x1616323232L) {
            fits(12L * Math.max(0, v));
            values.take(Math.max(0, v));
        }
        return v;
    }

    @Override
    public long readUInt32() throws IOException {
        return readInt32() & 0xffffffffL;
    }

    @Override
    public String readString16Fixed(int len) throws IOException {
        fits(2L * len);
        read = 0;
        return in.readString16Fixed(len);
    }

    @Override
    public int[] readInt32Array(int count) throws IOException {
        fits(4L * count);
        return in.readInt32Array(count);
    }

    @Override
    public byte[] readInt8Array(int count) throws IOException {
        fits(count);
        return in.readInt8Array(count);
    }

    @Override
    public long skip(long count) throws IOException {
        // The text of an XML whose value does not say its size: jadx goes back 2, and does not
        // move.
        if (count < 0 && values != null) throw new IOException("It goes back");
        fits(count);
        read = 0;
        return in.skip(count);
    }

    @Override
    public void checkInt8(int expected, String error) throws IOException {
        if (readInt8() != expected) throw new IOException(error);
    }

    @Override
    public void checkInt16(int expected, String error) throws IOException {
        if (readInt16() != expected) throw new IOException(error);
    }

    @Override
    public void checkPos(long expected, String error) throws IOException {
        if (getPos() != expected) throw new IOException(error);
    }

    /** Also where each value of a table begins. */
    @Override
    public void skipToPos(long expected, String error) throws IOException {
        long pos = getPos();
        if (pos > expected) throw new IOException(error);
        if (pos < expected) skip(expected - pos);
        read = 0;
        inEntry = expected < typeEnd ? 0 : -1;
        if (values != null) values.take(1);
    }

    /** Only where the chunk of a type begins, in a table: after its 8 bytes of header. */
    @Override
    public void mark(int len) {
        in.mark(len);
        inType = 0;
        typeEnd = in.getPos() - 8 + (len & 0xffffffffL);
    }

    @Override
    public void reset() throws IOException {
        in.reset();
        read = 0;
    }

    @Override
    public void readFully(byte[] b, int off, int len) throws IOException {
        fits(len);
        in.readFully(b, off, len);
    }

    @Override
    public void readFully(byte[] b) throws IOException {
        readFully(b, 0, b.length);
    }

    @Override
    public int read() throws IOException {
        return in.read();
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        return in.read(b, off, len);
    }
}
