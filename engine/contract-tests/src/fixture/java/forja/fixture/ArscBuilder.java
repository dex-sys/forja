package forja.fixture;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Builds a {@code resources.arsc} with strings, plurals and string arrays in several languages, so
 * that fixtures and tests have a table without aapt2. Ids go by kind and by the order in which a
 * name first appears: the first string is {@code 0x7f010000}, the first plural {@code 0x7f020000},
 * the first array {@code 0x7f030000}.
 */
public final class ArscBuilder {

    private final List<String> types = new ArrayList<>(List.of("string", "plurals", "array"));

    /** The quantities of a plural, as the attributes' ids the table names them by. */
    private static final Map<String, Integer> QUANTITIES =
            Map.of(
                    "other", 0x01000004,
                    "zero", 0x01000005,
                    "one", 0x01000006,
                    "two", 0x01000007,
                    "few", 0x01000008,
                    "many", 0x01000009);

    /** A value: one text for a string, several items for a plural or an array. */
    private record Value(String text, List<Map.Entry<Integer, String>> items) {}

    /** By type: the names, in order, and what each language holds for them. */
    private final List<List<String>> names =
            List.of(new ArrayList<>(), new ArrayList<>(), new ArrayList<>());

    /** Where each name is in its list. */
    private final List<Map<String, Integer>> entries =
            List.of(new HashMap<>(), new HashMap<>(), new HashMap<>());

    private final List<Map<String, Map<Integer, Value>>> values =
            List.of(new LinkedHashMap<>(), new LinkedHashMap<>(), new LinkedHashMap<>());

    private final List<String> strings = new ArrayList<>();
    private final Map<String, Integer> pool = new LinkedHashMap<>();

    /**
     * A string in a language: {@code ""} for the default values, else {@code es}, {@code pt-rBR}.
     */
    public ArscBuilder string(String locale, String name, String value) {
        return put(0, locale, name, new Value(value, null));
    }

    /** Another name for the type of the strings: a table can call it anything. */
    public ArscBuilder stringType(String name) {
        types.set(0, name);
        return this;
    }

    /** A plural, by quantity ({@code one}, {@code other}…), in the order given. */
    public ArscBuilder plural(String locale, String name, Map<String, String> byQuantity) {
        var items = new ArrayList<Map.Entry<Integer, String>>();
        byQuantity.forEach((q, v) -> items.add(Map.entry(QUANTITIES.get(q), v)));
        return put(1, locale, name, new Value(null, items));
    }

    /** A string array. */
    public ArscBuilder array(String locale, String name, List<String> of) {
        var items = new ArrayList<Map.Entry<Integer, String>>();
        for (String v : of) items.add(Map.entry(0x02000000 + items.size(), v));
        return put(2, locale, name, new Value(null, items));
    }

    private ArscBuilder put(int type, String locale, String name, Value value) {
        List<String> all = names.get(type);
        int entry =
                entries.get(type)
                        .computeIfAbsent(
                                name,
                                n -> {
                                    all.add(n);
                                    return all.size() - 1;
                                });
        values.get(type).computeIfAbsent(locale, l -> new LinkedHashMap<>()).put(entry, value);
        return this;
    }

    public byte[] build(String packageName) {
        strings.clear();
        pool.clear();
        var keys = new ArrayList<String>();
        var chunks = new ByteArrayOutputStream();
        for (int t = 0; t < types.size(); t++) {
            int count = names.get(t).size();
            if (count == 0) continue;
            int firstKey = keys.size();
            keys.addAll(names.get(t));
            ByteBuffer spec = chunk(0x0202, 16, 16 + 4 * count);
            spec.put((byte) (t + 1)).put((byte) 0).putShort((short) 0).putInt(count);
            chunks.writeBytes(spec.array());
            for (var config : values.get(t).entrySet()) {
                chunks.writeBytes(type(t + 1, config.getKey(), count, firstKey, config.getValue()));
            }
        }
        byte[] global = stringPool(strings);
        byte[] typeNames = stringPool(types);
        byte[] keyNames = stringPool(keys);
        int header = 288;
        ByteBuffer pack =
                chunk(0x0200, header, header + typeNames.length + keyNames.length + chunks.size());
        pack.putInt(0x7f);
        byte[] name = packageName.getBytes(StandardCharsets.UTF_16LE);
        pack.put(name, 0, Math.min(name.length, 254));
        pack.position(8 + 4 + 256);
        pack.putInt(header).putInt(types.size());
        pack.putInt(header + typeNames.length).putInt(keys.size()).putInt(0);
        pack.put(typeNames).put(keyNames).put(chunks.toByteArray());
        ByteBuffer table = chunk(0x0002, 12, 12 + global.length + pack.capacity());
        table.putInt(1).put(global).put(pack.array());
        return table.array();
    }

    /** Two tables with the same values as one: the packages of both, and the pool of the first. */
    public static byte[] joined(byte[] first, byte[] second) {
        ByteBuffer other = ByteBuffer.wrap(second).order(ByteOrder.LITTLE_ENDIAN);
        int pack = 12 + other.getInt(12 + 4); // past the header and the pool of values
        ByteBuffer table = chunk(0x0002, 12, first.length + second.length - pack);
        table.putInt(2).put(first, 12, first.length - 12);
        table.put(second, pack, second.length - pack);
        return table.array();
    }

    /** The values of one type in one language. */
    private byte[] type(int id, String locale, int count, int firstKey, Map<Integer, Value> of) {
        var entries = new ByteArrayOutputStream();
        var offsets = new int[count];
        for (int i = 0; i < count; i++) {
            Value v = of.get(i);
            offsets[i] = v == null ? -1 : entries.size();
            if (v == null) continue;
            if (v.items() == null) {
                ByteBuffer b = buffer(16);
                b.putShort((short) 8).putShort((short) 0).putInt(firstKey + i);
                value(b, v.text());
                entries.writeBytes(b.array());
            } else {
                ByteBuffer b = buffer(16 + 12 * v.items().size());
                b.putShort((short) 16).putShort((short) 1).putInt(firstKey + i);
                b.putInt(0).putInt(v.items().size());
                for (var item : v.items()) {
                    b.putInt(item.getKey());
                    value(b, item.getValue());
                }
                entries.writeBytes(b.array());
            }
        }
        int config = 64;
        int header = 20 + config;
        int start = header + 4 * count;
        ByteBuffer b = chunk(0x0201, header, start + entries.size());
        b.put((byte) id).put((byte) 0).putShort((short) 0).putInt(count).putInt(start);
        b.putInt(config);
        if (!locale.isEmpty()) {
            // Past the config's size and its mcc and mnc: two letters of language, two of region.
            b.position(20 + 8);
            b.put(locale.substring(0, 2).getBytes(StandardCharsets.US_ASCII));
            int region = locale.indexOf("-r");
            if (region > 0) {
                b.put(locale.substring(region + 2).getBytes(StandardCharsets.US_ASCII));
            }
        }
        b.position(header);
        for (int o : offsets) b.putInt(o);
        b.put(entries.toByteArray());
        return b.array();
    }

    private void value(ByteBuffer b, String text) {
        int at =
                pool.computeIfAbsent(
                        text,
                        s -> {
                            strings.add(s);
                            return strings.size() - 1;
                        });
        b.putShort((short) 8).put((byte) 0).put((byte) 3).putInt(at);
    }

    /** A UTF-16 string pool. */
    private static byte[] stringPool(List<String> of) {
        var data = new ByteArrayOutputStream();
        var offsets = new ArrayList<Integer>();
        for (String s : of) {
            offsets.add(data.size());
            int length = s.length();
            ByteBuffer b =
                    buffer((length > 0x7fff ? 6 : 4) + 2 * length); // with its terminating NUL
            if (length > 0x7fff) b.putShort((short) (0x8000 | length >> 16));
            b.putShort((short) length).put(s.getBytes(StandardCharsets.UTF_16LE));
            data.writeBytes(b.array());
        }
        while (data.size() % 4 != 0) data.write(0);
        int start = 28 + 4 * of.size();
        ByteBuffer b = chunk(0x0001, 28, start + data.size());
        b.putInt(of.size()).putInt(0).putInt(0).putInt(start).putInt(0);
        offsets.forEach(b::putInt);
        b.put(data.toByteArray());
        return b.array();
    }

    private static ByteBuffer chunk(int type, int headerSize, int size) {
        ByteBuffer b = buffer(size);
        b.putShort((short) type).putShort((short) headerSize).putInt(size);
        return b;
    }

    private static ByteBuffer buffer(int size) {
        return ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
    }
}
