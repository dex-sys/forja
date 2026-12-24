package forja.adapter;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Writes small Hermes files, in the layout of 16 bytes a function header or of 12 (S3-14). */
final class HermesBuilder {
    private record Text(String text, boolean identifier, boolean utf16, boolean overflow) {}

    private record Fn(int name, int params, int size, int offset, boolean large) {}

    private final int version;
    private final int headerSize;
    private final List<Text> texts = new ArrayList<>();
    private final List<Fn> functions = new ArrayList<>();

    HermesBuilder(int version) {
        this.version = version;
        this.headerSize = version >= 98 ? 12 : 16;
    }

    HermesBuilder string(String text) {
        return add(text, false, false, false);
    }

    HermesBuilder identifier(String text) {
        return add(text, true, false, false);
    }

    HermesBuilder utf16(String text) {
        return add(text, false, true, false);
    }

    HermesBuilder overflow(String text) {
        return add(text, false, false, true);
    }

    private HermesBuilder add(String text, boolean identifier, boolean utf16, boolean overflow) {
        texts.add(new Text(text, identifier, utf16, overflow || text.length() >= 255));
        return this;
    }

    /** {@code params} counts {@code this}, as the file does. */
    HermesBuilder function(int name, int params, int size, int offset) {
        functions.add(new Fn(name, params, size, offset, headerSize == 12));
        return this;
    }

    /** One whose header is apart. */
    HermesBuilder largeFunction(int name, int params, int size, int offset) {
        functions.add(new Fn(name, params, size, offset, true));
        return this;
    }

    byte[] build() {
        var storage = new ByteArrayOutputStream();
        var table = new ArrayList<Integer>();
        var overflow = new ArrayList<int[]>();
        for (Text t : texts) {
            byte[] bytes =
                    t.text.getBytes(
                            t.utf16 ? StandardCharsets.UTF_16LE : StandardCharsets.ISO_8859_1);
            int offset = storage.size();
            storage.writeBytes(bytes);
            int length = t.text.length();
            if (t.overflow) {
                table.add((t.utf16 ? 1 : 0) | overflow.size() << 1 | 255 << 24);
                overflow.add(new int[] {offset, length});
            } else {
                table.add((t.utf16 ? 1 : 0) | offset << 1 | length << 24);
            }
        }
        // Runs of one kind.
        var kinds = new ArrayList<Integer>();
        for (int i = 0; i < texts.size(); ) {
            int j = i;
            while (j < texts.size() && texts.get(j).identifier == texts.get(i).identifier) j++;
            kinds.add((j - i) | (texts.get(i).identifier ? 0x80000000 : 0));
            i = j;
        }
        int sections =
                functions.size() * headerSize
                        + (kinds.size() + table.size()) * 4
                        + overflow.size() * 8
                        + storage.size();
        long large = functions.stream().filter(Fn::large).count();
        // The large headers go last, aligned; with none, the file ends with the strings.
        int largeAt = (128 + sections + 3) & ~3;
        // A large header is 16 bytes, or 20 in the layout of 12: none is left over at the end.
        int unused = headerSize == 16 ? 4 : 0;
        int length = large == 0 ? 128 + sections : largeAt + (int) large * 20 - unused;
        var out = ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
        out.putLong(0x1F1903C103BC1FC6L).putInt(version);
        out.putInt(32, out.capacity()).putInt(40, functions.size()).putInt(44, kinds.size());
        out.putInt(48, 0).putInt(52, texts.size()).putInt(56, overflow.size());
        out.putInt(60, storage.size());
        out.position(128);
        int next = largeAt;
        for (Fn f : functions) {
            if (!f.large) {
                out.putInt(f.offset | f.params << 25).putInt(f.size | f.name << 15);
                out.putInt(0).putInt(0);
                continue;
            }
            if (headerSize == 16) {
                out.putInt(next & 0x1ffffff).putInt(0).putInt(next >>> 16).putInt(0x20 << 24);
                out.putInt(next, f.offset).putInt(next + 4, f.params);
                out.putInt(next + 8, f.size).putInt(next + 12, f.name);
            } else {
                out.putInt(next).putInt(0).putInt(0x20 << 24);
                out.putInt(next, f.offset).putInt(next + 4, f.params);
                out.putInt(next + 12, f.size).putInt(next + 16, f.name);
            }
            next += 20;
        }
        kinds.forEach(out::putInt);
        table.forEach(out::putInt);
        overflow.forEach(o -> out.putInt(o[0]).putInt(o[1]));
        out.put(storage.toByteArray());
        return out.array();
    }
}
