package forja.adapter;

import forja.protocol.NodeIds;
import forja.protocol.ResourceStringsResult;
import forja.protocol.StringLocale;
import forja.protocol.StringRow;
import jadx.api.JadxDecompiler;
import jadx.api.plugins.input.data.annotations.EncodedValue;
import jadx.api.plugins.input.data.attributes.JadxAttrType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jetbrains.annotations.Nullable;

/**
 * The strings of each language (S2-11), from the {@code res/values*} files jadx makes from the
 * table (as {@link ResourceTree} has them). Nothing is decompiled.
 *
 * <p>No lock: two requests at once may read the same files twice, and a cancelled one never waits.
 */
final class StringsTable {

    static final int MAX_ROWS = 200_000;
    static final int MAX_VALUE = 10_000;
    static final int SLICE = 5_000;

    /** Characters of all the values of a language together: 200,000 values of 10,000 do not fit. */
    static final long MAX_CHARS = 20_000_000;

    private static final int MAX_NAME = 500;

    private static final Pattern VALUES = Pattern.compile("res/values(?:-([^/]*))?/([^/]+)\\.xml");

    private static final List<String> USUAL = List.of("strings", "plurals", "arrays");

    /** A file with strings: its language and where it is. */
    private record Source(String locale, ResourceTree.ValuesFile file) {}

    /** The rows of one language, within the limits. */
    private record Read(String locale, List<StringRow> rows, int left, int unread) {}

    private final ResourceTree resources;
    private final JadxDecompiler jadx;
    private final PackageTree tree;
    private volatile @Nullable List<StringLocale> locales;
    private volatile @Nullable Map<String, String> fields; // "string/name" → field node id
    private volatile @Nullable Read last;

    StringsTable(JadxDecompiler jadx, ResourceTree resources, PackageTree tree) {
        this.jadx = jadx;
        this.resources = resources;
        this.tree = tree;
    }

    ResourceStringsResult strings(String locale, int from, Runnable checkCancelled) {
        List<Source> sources = sources();
        List<StringLocale> all = locales;
        if (all == null) locales = all = count(sources, checkCancelled);
        Read read = last;
        if (read == null || !read.locale.equals(locale)) {
            last = read = read(sources, locale, checkCancelled);
        }
        int total = read.rows.size();
        List<StringRow> slice =
                read.rows.subList(Math.min(from, total), Math.min(from + SLICE, total));
        return new ResourceStringsResult(all, List.copyOf(slice), total, read.left, read.unread);
    }

    /** The files named for strings; in an APK with none of those names, every values file. */
    private List<Source> sources() {
        var usual = new ArrayList<Source>();
        var all = new ArrayList<Source>();
        for (ResourceTree.ValuesFile file : resources.valuesFiles()) {
            Matcher m = VALUES.matcher(file.path());
            if (!m.matches()) continue;
            var source = new Source(m.group(1) == null ? "" : m.group(1), file);
            all.add(source);
            if (USUAL.contains(m.group(2))) usual.add(source);
        }
        return usual.isEmpty() ? all : usual;
    }

    private static List<StringLocale> count(List<Source> sources, Runnable checkCancelled) {
        var counts = new TreeMap<String, Integer>(); // "", the default, sorts first
        for (Source s : sources) {
            int[] n = {0};
            ValuesXml.read(
                    s.file.text().get(),
                    0,
                    (resource, name, value, cut, kind, line) -> n[0]++,
                    checkCancelled);
            if (n[0] > 0) counts.merge(s.locale, n[0], Integer::sum);
        }
        return counts.entrySet().stream()
                .map(e -> new StringLocale(e.getKey(), e.getValue()))
                .toList();
    }

    private Read read(List<Source> sources, String locale, Runnable checkCancelled) {
        var rows = new ArrayList<StringRow>();
        var fieldOf = fields(checkCancelled);
        long[] chars = {0};
        int[] left = {0};
        int unread = resources.tableFailed() ? 1 : 0;
        for (Source s : sources) {
            if (!s.locale.equals(locale)) continue;
            String file = NodeIds.ofResource(s.file.path());
            boolean whole =
                    ValuesXml.read(
                            s.file.text().get(),
                            MAX_VALUE,
                            (resource, name, value, cut, kind, line) -> {
                                if (rows.size() >= MAX_ROWS
                                        || chars[0] + value.length() > MAX_CHARS) {
                                    left[0]++;
                                    return;
                                }
                                chars[0] += value.length();
                                String type = kind.equals(ValuesXml.PLURAL) ? "plurals" : kind;
                                rows.add(
                                        new StringRow(
                                                name.length() > MAX_NAME
                                                        ? name.substring(0, MAX_NAME)
                                                        : name,
                                                value,
                                                kind,
                                                line,
                                                file,
                                                fieldOf.get(type + "/" + resource),
                                                cut ? true : null));
                            },
                            checkCancelled);
            if (!whole) unread++;
        }
        return new Read(locale, rows, left[0], unread);
    }

    /**
     * The field of each string in the {@code R} classes. The resource's id finds it: the names of
     * the fields may be obfuscated. Of several ({@code R} classes repeat ids), the most used one.
     */
    private Map<String, String> fields(Runnable checkCancelled) {
        Map<String, String> known = fields;
        if (known != null) return known;
        Map<Integer, String> names = jadx.getRoot().getConstValues().getResourcesNames();
        var best = new HashMap<String, FieldNode>();
        for (ClassNode cls : jadx.getRoot().getClasses(true)) {
            String raw = cls.getRawName();
            if (!raw.endsWith("R$string")
                    && !raw.endsWith("R$plurals")
                    && !raw.endsWith("R$array")) {
                continue;
            }
            checkCancelled.run();
            Set<String> own = ownFields(cls);
            for (FieldNode field : cls.getFields()) {
                EncodedValue constant = field.get(JadxAttrType.CONSTANT_VALUE);
                if (constant == null || !(constant.getValue() instanceof Integer id)) continue;
                String name = names.get(id);
                if (name == null || !own.contains(field.getFieldInfo().getName())) continue;
                FieldNode other = best.get(name);
                if (other == null || field.getUseIn().size() > other.getUseIn().size()) {
                    best.put(name, field);
                }
            }
        }
        var out = new HashMap<String, String>();
        best.forEach((name, field) -> {
            String id = Ids.of(field);
            if (tree.find(Ids.of(field.getParentClass())) != null) out.put(name, id);
        });
        fields = out;
        return out;
    }

    /**
     * The names of the fields the class has in the APK. jadx adds to an {@code R} class (or makes a
     * new one) a field for each resource it lacks: no code uses it.
     */
    private static Set<String> ownFields(ClassNode cls) {
        var names = new HashSet<String>();
        if (cls.getClsData() != null) {
            cls.getClsData()
                    .visitFieldsAndMethods(field -> names.add(field.getName()), method -> {});
        }
        return names;
    }
}
