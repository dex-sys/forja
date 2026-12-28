package forja.adapter;

import forja.protocol.SearchGroup;
import forja.protocol.SearchTextResult;
import forja.protocol.TreeNode;
import forja.protocol.UsagePlace;
import jadx.api.ICodeInfo;
import jadx.api.impl.SimpleCodeInfo;
import jadx.core.dex.nodes.ClassNode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.function.BiFunction;
import java.util.function.IntFunction;
import java.util.function.Predicate;
import java.util.function.ToIntFunction;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Search in the code and the resources (S2-07), a slice of a fixed order at a time: the app gets
 * results as they are found, and stops by not asking for more.
 */
final class ProjectSearch {

    private static final Logger log = LoggerFactory.getLogger(ProjectSearch.class);

    /** Places sent for one class or file; all are counted. */
    static final int MAX_PLACES = 100;

    /**
     * A slice is answered once it holds this many places, even if it has time left: thousands of
     * lines at once take the app longer to receive than it may stop for (RNF-01).
     */
    static final int MAX_SLICE_PLACES = 1_000;

    /** A slice is answered after about this long, with what it has searched. */
    private static final long SLICE_NANOS = TimeUnit.MILLISECONDS.toNanos(250);

    private final PackageTree tree;
    private final ResourceTree resources;
    private final LruCodeCache cache;
    private final DecompileGate gate;
    private final LoadMarks marks;
    private final BiFunction<String, Runnable, HermesFile> hermes;
    private final CodeTexts texts = new CodeTexts();

    /** Where the texts are kept between sessions (S3-08), without the names the user gives. */
    private final @Nullable TextStore store;

    /** The classes that show, or showed since the APK was opened, a name of the user's. */
    private final Set<String> renamed = ConcurrentHashMap.newKeySet();

    private volatile Renames.Words words = Renames.Words.NONE;

    /** The classes whose text is in the store. */
    private final Set<String> stored = ConcurrentHashMap.newKeySet();

    /** Whether the store's texts are in {@link #texts}. */
    private boolean restored;

    private volatile @Nullable List<ClassNode> order;
    private volatile @Nullable Map<ClassNode, Integer> ranks;
    private volatile @Nullable List<TreeNode> files;

    /**
     * @param hermes reads a Hermes file by its node (S3-14); throws {@link HermesFormatException}
     * @param store null to keep nothing on disk; closed with this
     */
    ProjectSearch(
            PackageTree tree,
            ResourceTree resources,
            LruCodeCache cache,
            DecompileGate gate,
            LoadMarks marks,
            BiFunction<String, Runnable, HermesFile> hermes,
            @Nullable TextStore store) {
        this.store = store;
        this.tree = tree;
        this.resources = resources;
        this.cache = cache;
        this.gate = gate;
        this.marks = marks;
        this.hermes = hermes;
    }

    /**
     * One item's text, and the node shown for it; a null text is a file that is not text.
     *
     * @param hermes the tables it has in place of a text
     */
    private record Item(
            TreeNode node,
            @Nullable String text,
            @Nullable HermesFile hermes,
            boolean failed,
            boolean java) {}

    SearchTextResult code(TextMatcher matcher, int from, int to, Runnable checkCancelled) {
        List<ClassNode> classes = order();
        // Behind the gate: no name changes meanwhile.
        if (store != null) gate.reading(this::restore);
        return slice(
                matcher,
                from,
                to,
                classes.size(),
                i -> {
                    ClassNode cls = classes.get(i);
                    String code = codeOf(cls, checkCancelled);
                    return new Item(tree.classNode(cls), code, null, code == null, true);
                },
                checkCancelled);
    }

    SearchTextResult resources(TextMatcher matcher, int from, int to, Runnable checkCancelled) {
        List<TreeNode> nodes = files();
        return slice(
                matcher,
                from,
                to,
                nodes.size(),
                i -> {
                    TreeNode node = nodes.get(i);
                    var file = resources.searchable(node.id());
                    var tables = file.hermes() ? hermes.apply(node.id(), checkCancelled) : null;
                    return new Item(node, file.code(), tables, file.failed(), false);
                },
                checkCancelled);
    }

    private SearchTextResult slice(
            TextMatcher matcher,
            int from,
            int to,
            int total,
            IntFunction<Item> read,
            Runnable checkCancelled) {
        int end = Math.min(to, total);
        if (from >= end) return new SearchTextResult(List.of(), total, total, 0, 0);
        long start = System.nanoTime();
        var groups = new ArrayList<SearchGroup>();
        int failed = 0;
        int partial = 0;
        int places = 0;
        int i = from;
        do {
            checkCancelled.run();
            try {
                Item item = read.apply(i);
                if (item.failed()) failed++;
                SearchGroup group = null;
                if (item.text() != null) group = match(matcher, i, item, checkCancelled);
                else if (item.hermes() != null) {
                    var found = rows(matcher, i, item, checkCancelled);
                    if (found.partial()) partial++;
                    group = found.group();
                }
                if (group != null) {
                    groups.add(group);
                    places += group.places().size();
                }
            } catch (CancellationException e) {
                throw e;
            } catch (RuntimeException | StackOverflowError e) {
                log.warn("Item {} could not be searched: {}", i, e.toString());
                failed++;
            }
            i++;
        } while (i < end && places < MAX_SLICE_PLACES && System.nanoTime() - start < SLICE_NANOS);
        return new SearchTextResult(groups, i, total, failed, partial);
    }

    private static @Nullable SearchGroup match(
            TextMatcher matcher, int index, Item item, Runnable checkCancelled) {
        String text = item.text();
        TextMatcher.Matches found = matcher.find(text, MAX_PLACES, checkCancelled);
        if (found.count() == 0) return null;
        int[] lineStarts = Usages.lineStarts(text);
        var oddNames = item.java() ? CodeNames.lazily(text) : null;
        List<UsagePlace> places =
                found.ranges().stream()
                        .map(r -> Usages.place(text, lineStarts, r[0], r[1], oddNames))
                        .toList();
        return new SearchGroup(index, item.node(), places, found.count());
    }

    /**
     * @param partial something of the file was not searched: it was cut when it was read, or the
     *     time ended
     */
    private record Rows(@Nullable SearchGroup group, boolean partial) {}

    /**
     * The rows of a Hermes file that match, each once: its strings, then its functions, both among
     * the places however many the other has.
     */
    private static Rows rows(TextMatcher matcher, int index, Item item, Runnable checkCancelled) {
        var strings = item.hermes().strings();
        var functions = item.hermes().functions();
        IntFunction<String> text = i -> strings.get(i).text();
        IntFunction<String> name = i -> functions.get(i).name();
        long end = matcher.deadline();
        var inStrings = matcher.rows(strings.size(), text, MAX_PLACES, end, checkCancelled);
        var inFunctions = matcher.rows(functions.size(), name, MAX_PLACES, end, checkCancelled);
        boolean partial = item.hermes().cut() || inStrings.partial() || inFunctions.partial();
        int count = Math.min(inStrings.count() + inFunctions.count(), TextMatcher.MAX_COUNT);
        if (count == 0) return new Rows(null, partial);
        int functionRows = inFunctions.rows().size();
        int stringRows =
                Math.min(
                        inStrings.rows().size(),
                        MAX_PLACES - Math.min(functionRows, MAX_PLACES / 2));
        var places = new ArrayList<UsagePlace>();
        for (int i = 0; i < stringRows; i++) {
            places.add(row(inStrings, i, text, UsagePlace.STRINGS));
        }
        for (int i = 0; i < functionRows && places.size() < MAX_PLACES; i++) {
            places.add(row(inFunctions, i, name, UsagePlace.FUNCTIONS));
        }
        return new Rows(new SearchGroup(index, item.node(), places, count), partial);
    }

    /** The {@code i}th row found, with the line of its text the match is in. */
    private static UsagePlace row(
            TextMatcher.RowMatches found, int i, IntFunction<String> textOf, String table) {
        int row = found.rows().get(i);
        int[] range = found.ranges().get(i);
        String text = textOf.apply(row);
        var place = Usages.place(text, Usages.lineStarts(text), range[0], range[1], null);
        return new UsagePlace(
                place.start(),
                place.end(),
                row,
                place.text(),
                place.from(),
                place.to(),
                null,
                table);
    }

    /**
     * The code of a top-level class: what the user has open, else what an earlier search kept, else
     * decompiled now, without entering the cache of the classes open. Null if jadx could not
     * generate it: what it gives then is not kept.
     */
    private @Nullable String codeOf(ClassNode cls, Runnable checkCancelled) {
        String key = cls.getRawName();
        if (!cache.contains(key)) {
            String kept = texts.get(key);
            if (kept != null) return kept;
        }
        gate.sweepIfDue(checkCancelled);
        String code =
                gate.reading(() -> {
                    boolean fresh = !cache.contains(key);
                    ICodeInfo read = cache.withoutCaching(() -> marks.code(cls));
                    if (fresh) gate.decompiled();
                    if (isFailure(read)) return null;
                    // Kept while no rename can run: code with old names must not outlive it.
                    keep(key, read.getCodeStr());
                    return read.getCodeStr();
                });
        gate.sweepIfDue(checkCancelled);
        return code;
    }

    /** What the store has, but for the classes that show a name of the user's: once. */
    private synchronized Void restore() {
        if (restored) return null;
        restored = true;
        var classes = new HashSet<String>();
        for (ClassNode cls : order()) classes.add(cls.getRawName());
        store.readAll((name, data, length) -> {
            if (!classes.contains(name)) return;
            stored.add(name);
            if (!renamed.contains(name)) texts.put(name, new CodeTexts.Stored(data, length));
        });
        Set<String> before = words.before();
        if (!before.isEmpty()) {
            texts.keysWhere(code -> hasAny(code, before)).forEach(this::forget);
        }
        return null;
    }

    private void keep(String key, String code) {
        CodeTexts.Stored kept = texts.put(key, code);
        if (store == null
                || kept == null
                || renamed.contains(key)
                || ofABadMoment(code)
                || hasAny(code, words.now())
                || !stored.add(key)) {
            return;
        }
        store.append(key, kept.data(), kept.length());
    }

    /** Whether a method failed for what this session had left, and may not in the next one. */
    private static boolean ofABadMoment(String code) {
        return code.contains("JADX ERROR")
                && (code.contains("OutOfMemoryError") || code.contains("StackOverflowError"));
    }

    private static boolean hasAny(String code, Set<String> names) {
        return names.stream().anyMatch(name -> CodeNames.hasWord(code, name));
    }

    /**
     * Whether jadx gave the stack trace of a failed generation in place of the code (see {@code
     * ClassNode.generateClassCode}): a plain info, where generated code carries its metadata. A
     * class with methods that did not decompile is code, with comments, and does not count.
     */
    private static boolean isFailure(ICodeInfo info) {
        return info instanceof SimpleCodeInfo && !info.getCodeStr().isEmpty();
    }

    /** Where each class comes in the search, by the id of the class or of one inside it. */
    ToIntFunction<String> classRank() {
        Map<ClassNode, Integer> map = ranks;
        if (map == null) {
            List<ClassNode> classes = order();
            map = new HashMap<>();
            for (int i = 0; i < classes.size(); i++) map.put(classes.get(i), i);
            ranks = map;
        }
        Map<ClassNode, Integer> built = map;
        return id -> {
            ClassNode cls = tree.find(id);
            Integer rank = cls == null ? null : built.get(cls.getTopParentClass());
            return rank == null ? built.size() : rank;
        };
    }

    /**
     * The top-level classes, the app's own first: those of the Manifest's package, then those that
     * share its first two names (its other modules), then the rest, mostly libraries.
     */
    private synchronized List<ClassNode> order() {
        List<ClassNode> built = order;
        if (built != null) return built;
        String own = resources.isEmpty() ? "" : resources.manifestPackage();
        int second = own.indexOf('.', own.indexOf('.') + 1);
        String family = own.indexOf('.') < 0 ? "" : second < 0 ? own : own.substring(0, second);
        ToIntFunction<ClassNode> group =
                c -> {
                    String pkg = c.getClassInfo().getPackage();
                    if (within(pkg, own)) return 0;
                    return within(pkg, family) ? 1 : 2;
                };
        built =
                tree.topLevel().stream()
                        .sorted(
                                Comparator.comparingInt(group)
                                        .thenComparing(c -> c.getClassInfo().getFullName())
                                        .thenComparing(ClassNode::getRawName))
                        .toList();
        order = built;
        return built;
    }

    private static boolean within(String pkg, String root) {
        return !root.isEmpty() && (pkg.equals(root) || pkg.startsWith(root + "."));
    }

    private List<TreeNode> files() {
        List<TreeNode> built = files;
        if (built == null) {
            built = resources.isEmpty() ? List.of() : resources.textFiles();
            files = built;
        }
        return built;
    }

    /** After all the names changed at once: {@code tops} show one that did. */
    void renamed(Collection<ClassNode> tops, Renames.Words now) {
        for (ClassNode top : tops) renamed.add(top.getRawName());
        clear(now);
    }

    private synchronized void clear(Renames.Words now) {
        words = now;
        texts.clear();
        restored = false;
    }

    /** With no search running. */
    void close() {
        texts.clear();
        if (store != null) store.close();
    }

    /** After some names changed: see {@link #forget} for the classes that show them. */
    void words(Renames.Words now) {
        words = now;
    }

    /** The top-level classes (raw names) whose code is kept and {@code wanted} takes. */
    List<String> keptWhere(Predicate<String> wanted) {
        return texts.keysWhere(wanted);
    }

    /** Drops the code kept of a top-level class (its raw name), which shows a changed name. */
    void forget(String key) {
        renamed.add(key);
        texts.remove(key);
    }
}
