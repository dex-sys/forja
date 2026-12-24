package forja.adapter;

import forja.protocol.NodeKind;
import forja.protocol.SymbolHit;
import forja.protocol.SymbolSearchResult;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.function.ToIntFunction;
import java.util.function.UnaryOperator;
import java.util.stream.IntStream;

/**
 * The names of a project's classes, methods and fields, for "go to class or symbol" (S2-05). Built
 * once, then searched on every keystroke: the entries live in flat arrays, with the mask of each
 * name's letters, so a search walks them without touching jadx.
 */
final class SymbolIndex {

    /** One class, method or field, as the index is built. */
    record Entry(
            String id,
            String kind,
            String name,
            String original,
            String detail,
            String owner,
            String classId) {}

    private static final int CHECK_EVERY = 8192;

    /** The search splits the index in up to this many parts, of at least MIN_PART entries. */
    private static final int PARALLELISM = Runtime.getRuntime().availableProcessors();

    private static final int MIN_PART = 32_768;

    private final Entry[] entries;
    private final boolean[] isClass;
    private final long[] masks;
    private final long[] originalMasks;

    /** Names with look-alikes, folded, and their masks (S2-21); null where there are none. */
    private final Folded[] folded;

    /** An entry's names with look-alikes, folded; null for the one that has none. */
    private record Folded(String name, long mask, String original, long originalMask) {
        static Folded of(Entry e) {
            String name = look(e.name());
            String original = e.original() == null ? null : look(e.original());
            if (name == null && original == null) return null;
            return new Folded(
                    name,
                    name == null ? 0 : Fuzzy.maskOf(name),
                    original,
                    original == null ? 0 : Fuzzy.maskOf(original));
        }

        private static String look(String name) {
            String look = LookAlikes.fold(name);
            return look == name ? null : look;
        }
    }

    SymbolIndex(List<Entry> list) {
        entries = list.toArray(Entry[]::new);
        int n = entries.length;
        isClass = new boolean[n];
        masks = new long[n];
        originalMasks = new long[n];
        folded = new Folded[n];
        for (int i = 0; i < n; i++) {
            Entry e = entries[i];
            isClass[i] = !isMember(e.kind());
            masks[i] = Fuzzy.maskOf(e.name());
            originalMasks[i] = e.original() == null ? 0 : Fuzzy.maskOf(e.original());
            folded[i] = Folded.of(e);
        }
    }

    int size() {
        return entries.length;
    }

    /**
     * A copy with the entries {@code update} changes (S3-01): a search under way keeps the one it
     * has. Much quicker than building it again: only the changed names are read.
     */
    SymbolIndex with(UnaryOperator<Entry> update) {
        return new SymbolIndex(this, update);
    }

    private SymbolIndex(SymbolIndex from, UnaryOperator<Entry> update) {
        entries = from.entries.clone();
        isClass = from.isClass;
        masks = from.masks.clone();
        originalMasks = from.originalMasks.clone();
        folded = from.folded.clone();
        searchOrder = from.searchOrder; // by class and position, which stay
        for (int i = 0; i < entries.length; i++) {
            Entry e = update.apply(entries[i]);
            if (e != entries[i]) set(i, e);
        }
    }

    private void set(int i, Entry e) {
        entries[i] = e;
        masks[i] = Fuzzy.maskOf(e.name());
        originalMasks[i] = e.original() == null ? 0 : Fuzzy.maskOf(e.original());
        folded[i] = Folded.of(e);
    }

    private static boolean isMember(String kind) {
        return kind.equals(NodeKind.METHOD)
                || kind.equals(NodeKind.FIELD)
                || kind.equals(NodeKind.CONSTANT);
    }

    /**
     * Every class the tree shows (inner ones too), with its methods and fields.
     *
     * @param checkCancelled called every few classes; throws to stop the build
     */
    static SymbolIndex of(List<ClassNode> topLevel, Runnable checkCancelled) {
        var out = new ArrayList<Entry>();
        for (int i = 0; i < topLevel.size(); i++) {
            if (i % CLASSES_PER_CHECK == 0) checkCancelled.run();
            addClass(out, topLevel.get(i));
        }
        return new SymbolIndex(out);
    }

    private static final int CLASSES_PER_CHECK = 64;

    private static void addClass(List<Entry> out, ClassNode cls) {
        if (cls.isAnonymous() || cls.isSynthetic() || cls.contains(AFlag.DONT_GENERATE)) return;
        var info = cls.getClassInfo();
        String classId = Ids.of(cls);
        String alias = info.getAliasShortName();
        out.add(
                new Entry(
                        classId,
                        PackageTree.kindOf(cls),
                        alias,
                        renamed(alias, info.getShortName()),
                        null,
                        info.getAliasPkg(),
                        classId));
        String owner = info.getAliasFullName();
        for (MethodNode mth : cls.getMethods()) {
            var mi = mth.getMethodInfo();
            if (mi.isConstructor() || mi.isClassInit()) continue;
            if (mth.getAccessFlags().isSynthetic() || mth.contains(AFlag.DONT_GENERATE)) continue;
            out.add(
                    new Entry(
                            Ids.of(mth),
                            NodeKind.METHOD,
                            mth.getAlias(),
                            renamed(mth.getAlias(), mth.getName()),
                            parameters(mi.getArgumentsTypes()),
                            owner,
                            classId));
        }
        for (FieldNode fld : cls.getFields()) {
            if (fld.getAccessFlags().isSynthetic() || fld.contains(AFlag.DONT_GENERATE)) continue;
            out.add(
                    new Entry(
                            Ids.of(fld),
                            Annotations.fieldKind(fld),
                            fld.getAlias(),
                            renamed(fld.getAlias(), fld.getName()),
                            shortType(fld.getType()),
                            owner,
                            classId));
        }
        for (ClassNode inner : cls.getInnerClasses()) addClass(out, inner);
    }

    static String renamed(String alias, String name) {
        return alias.equals(name) ? null : name;
    }

    static String parameters(List<ArgType> args) {
        var out = new StringBuilder("(");
        for (int i = 0; i < args.size(); i++) {
            if (i > 0) out.append(", ");
            out.append(shortType(args.get(i)));
        }
        return out.append(')').toString();
    }

    /**
     * {@code java.lang.String[]} → {@code String[]}; {@code a.Outer$Inner} → {@code Outer.Inner}.
     */
    static String shortType(ArgType type) {
        String full = type.toString();
        int generic = full.indexOf('<');
        String head = generic < 0 ? full : full.substring(0, generic);
        String tail = generic < 0 ? "" : full.substring(generic);
        return head.substring(head.lastIndexOf('.') + 1).replace('$', '.') + tail;
    }

    /**
     * How many of the {@code limit} hits go to classes: all they need, except that members keep up
     * to half (as many as there are, if fewer). Whatever one side does not use, the other gets.
     */
    static int classShare(int limit, int classes, int members) {
        int forMembers = Math.min(members, limit / 2);
        return Math.min(classes, limit - forMembers);
    }

    /** A hit kept: where it is, its score, and how it matched. */
    private record Found(int index, int score, int[] marks, boolean byOriginal) {}

    /**
     * The classes and members whose name (or original name) matches {@code query}: the best classes
     * first, then the best members (decision of the PO), at most {@code limit} in all. Members keep
     * up to half of it (see {@link #classShare}): many weak class matches must not hide a method
     * whose name is exactly the query.
     *
     * <p>The walk keeps only numbers: each hit's score and the length of its name packed in a
     * {@code long}, in two heaps of {@code limit}. The marks are worked out again for the few kept.
     *
     * @param checkCancelled called now and then; throws to stop the search
     */
    SymbolSearchResult search(String query, int limit, Runnable checkCancelled) {
        return search(
                query, limit, checkCancelled, Math.min(PARALLELISM, entries.length / MIN_PART));
    }

    /** As {@link #search(String, int, Runnable)}, in {@code parts} parts (for tests). */
    SymbolSearchResult search(String query, int limit, Runnable checkCancelled, int parts) {
        Fuzzy.Query q = Fuzzy.query(query.strip());
        // Each part of the index on its own core, each with its own heaps; then the best of all.
        parts = Math.max(1, parts);
        int per = (entries.length + parts - 1) / parts;
        List<Part> scanned =
                IntStream.range(0, parts)
                        .parallel()
                        .mapToObj(k ->
                                scan(
                                        q,
                                        k * per,
                                        Math.min(entries.length, (k + 1) * per),
                                        limit,
                                        checkCancelled))
                        .toList();
        var classes = new TopK(limit);
        var members = new TopK(limit);
        boolean more = false;
        for (Part part : scanned) {
            more |= part.more();
            more |= !classes.offerAll(part.classes());
            more |= !members.offerAll(part.members());
        }
        var matcher = new Both(q);
        var hits = new ArrayList<SymbolHit>(Math.min(limit, classes.size() + members.size()));
        int forClasses = classShare(limit, classes.size(), members.size());
        for (TopK keep : List.of(classes, members)) {
            int upTo = keep == classes ? forClasses : limit;
            var kept = new ArrayList<Found>(keep.size());
            for (int k = 0; k < keep.size(); k++) {
                int found = keep.index(k);
                boolean byOriginal = found < 0;
                int i = byOriginal ? ~found : found;
                Entry e = entries[i];
                int score = byOriginal ? matcher.original(i) : matcher.name(i);
                kept.add(new Found(i, score, matcher.marks(), byOriginal));
            }
            // Which ones stay: the heap's own order (score, shorter name, earlier), then shown.
            kept.sort(
                    Comparator.comparingInt((Found f) -> -f.score())
                            .thenComparingInt(f -> entries[f.index()].name().length())
                            .thenComparingInt(Found::index));
            var shown =
                    new ArrayList<>(
                            kept.subList(
                                    0, Math.max(0, Math.min(kept.size(), upTo - hits.size()))));
            shown.sort(better());
            for (Found f : shown) hits.add(hit(f));
        }
        if (classes.size() + members.size() > hits.size()) more = true;
        return new SymbolSearchResult(hits, more);
    }

    /** A name of {@link #grep} that takes longer than this counts against the budget. */
    private static final long SLOW_NAME_NANOS = 1_000_000;

    /** The time {@link #grep} may spend in slow names before it answers with what it has. */
    private static final long SLOW_NAMES_BUDGET_NANOS = 2_000_000_000L;

    /**
     * The entries in the order of a text search, worked out on the first one; see {@link #grep}.
     */
    private volatile long[] searchOrder;

    /**
     * The classes and members whose name (or original name) matches {@code matcher} (S2-07):
     * classes first, then members, each in the order of the classes a search goes through. Not
     * fuzzy and not ranked. {@code limit} is shared as in {@link #search}.
     *
     * @param classRank where the class with an id comes in the search; the same on every call
     * @param checkCancelled called now and then; throws to stop the search
     */
    SymbolSearchResult grep(
            TextMatcher matcher,
            int limit,
            ToIntFunction<String> classRank,
            Runnable checkCancelled) {
        var classes = new ArrayList<Found>();
        var members = new ArrayList<Found>();
        boolean tooSlow = false;
        // Time gone in slow names: an expression may be slow on each, just short of its limit,
        // and there are hundreds of thousands. A plain one takes microseconds and never counts.
        long slow = 0;
        long[] order = searchOrder(classRank);
        for (int k = 0; k < order.length; k++) {
            if ((k & (CHECK_EVERY - 1)) == 0) checkCancelled.run();
            if (classes.size() > limit && members.size() > limit) break;
            if (slow > SLOW_NAMES_BUDGET_NANOS) {
                tooSlow = true; // the rest is not searched
                break;
            }
            int i = (int) order[k]; // the low half
            var keep = isClass[i] ? classes : members;
            if (keep.size() > limit) continue;
            Entry e = entries[i];
            long start = System.nanoTime();
            try {
                boolean byOriginal = false;
                int[] at = matcher.first(e.name(), checkCancelled);
                if (at == null && e.original() != null) {
                    at = matcher.first(e.original(), checkCancelled);
                    byOriginal = true;
                }
                if (at == null) continue;
                int[] marks = IntStream.range(at[0], at[1]).toArray();
                keep.add(new Found(i, 0, marks, byOriginal));
            } catch (TextMatcher.TooSlowException ex) {
                tooSlow = true;
            } finally {
                long took = System.nanoTime() - start;
                if (took > SLOW_NAME_NANOS) slow += took;
            }
        }
        int forClasses = classShare(limit, classes.size(), members.size());
        var hits = new ArrayList<SymbolHit>();
        for (Found f : classes.subList(0, forClasses)) hits.add(hit(f));
        for (Found f : members.subList(0, Math.min(members.size(), limit - forClasses))) {
            hits.add(hit(f));
        }
        boolean more = tooSlow || classes.size() + members.size() > hits.size();
        return new SymbolSearchResult(hits, more);
    }

    /** Each entry's index, sorted by its class's rank and then as built. */
    private long[] searchOrder(ToIntFunction<String> classRank) {
        long[] order = searchOrder;
        if (order != null) return order;
        order = new long[entries.length];
        for (int i = 0; i < order.length; i++) {
            order[i] = ((long) classRank.applyAsInt(entries[i].classId()) << 32) | i;
        }
        Arrays.sort(order);
        searchOrder = order;
        return order;
    }

    /** What one part of the index holds for a query: its best classes and members. */
    private record Part(TopK classes, TopK members, boolean more) {}

    /**
     * A query and its look-alike reading, for one thread. A name is read as written; only if that
     * fails and it has look-alikes, as it looks, scoring one less: the exact one goes first.
     */
    private final class Both {
        final Fuzzy.Query q;
        final Fuzzy.Query qf;
        private final Fuzzy.Matcher exact;
        private final Fuzzy.Matcher alike;
        private Fuzzy.Matcher last;

        Both(Fuzzy.Query q) {
            this.q = q;
            String look = LookAlikes.fold(q.text());
            this.qf = look == q.text() ? q : Fuzzy.query(look);
            this.exact = new Fuzzy.Matcher(q);
            this.alike = new Fuzzy.Matcher(qf);
        }

        int name(int i) {
            int score = score(exact, entries[i].name());
            Folded f = folded[i];
            return score == Fuzzy.NO_MATCH && f != null && f.name() != null
                    ? alike(f.name())
                    : score;
        }

        int original(int i) {
            int score = score(exact, entries[i].original());
            Folded f = folded[i];
            return score == Fuzzy.NO_MATCH && f != null && f.original() != null
                    ? alike(f.original())
                    : score;
        }

        private int score(Fuzzy.Matcher m, String name) {
            last = m;
            return m.score(name);
        }

        private int alike(String name) {
            int score = score(alike, name);
            return score == Fuzzy.NO_MATCH ? score : score - 1;
        }

        /** The positions matched in the last name scored: the same in the real one. */
        int[] marks() {
            return last.marks();
        }

        boolean mayName(int i) {
            Folded f = folded[i];
            return Fuzzy.mayMatch(q, masks[i])
                    || (f != null && f.name() != null && Fuzzy.mayMatch(qf, f.mask()));
        }

        boolean mayOriginal(int i) {
            if (entries[i].original() == null) return false;
            Folded f = folded[i];
            return Fuzzy.mayMatch(q, originalMasks[i])
                    || (f != null && f.original() != null && Fuzzy.mayMatch(qf, f.originalMask()));
        }
    }

    /** One part of the walk of {@link #search}: entries {@code from} (included) to {@code to}. */
    private Part scan(Fuzzy.Query q, int from, int to, int limit, Runnable checkCancelled) {
        var matcher = new Both(q);
        var classes = new TopK(limit);
        var members = new TopK(limit);
        // Whether a name matched and was not kept: more than the hits.
        boolean more = false;
        for (int i = from; i < to; i++) {
            if (((i - from) & (CHECK_EVERY - 1)) == 0) checkCancelled.run();
            Entry e = entries[i];
            TopK keep = isClass[i] ? classes : members;
            boolean byName = matcher.mayName(i);
            boolean byOriginal = matcher.mayOriginal(i);
            if (!byName && !byOriginal) continue;
            if (keep.full() && !canBeat(q, keep, e, byName, byOriginal)) {
                // Left out, but it may match: say there is more (scored until one does).
                if (!more) {
                    more =
                            (byName && matcher.name(i) != Fuzzy.NO_MATCH)
                                    || (byOriginal && matcher.original(i) != Fuzzy.NO_MATCH);
                }
                continue;
            }
            int score = byName ? matcher.name(i) : Fuzzy.NO_MATCH;
            int found = i;
            if (score == Fuzzy.NO_MATCH && byOriginal) {
                score = matcher.original(i);
                found = ~i; // by its original name
            }
            if (score == Fuzzy.NO_MATCH) continue;
            if (!keep.offer(key(score, e.name().length()), found)) more = true;
        }
        return new Part(classes, members, more);
    }

    /**
     * Whether the entry could beat the worst kept at best. Equal is not enough: the entries come in
     * order, and on equal keys the earlier one wins.
     */
    private static boolean canBeat(
            Fuzzy.Query q, TopK keep, Entry e, boolean byName, boolean byOriginal) {
        int length = e.name().length();
        int best = byName ? Fuzzy.bestPossible(q, length) : Fuzzy.NO_MATCH;
        if (byOriginal) best = Math.max(best, Fuzzy.bestPossible(q, e.original().length()));
        return best != Fuzzy.NO_MATCH && key(best, length) > keep.worstKey();
    }

    /** Better first: score, then the shorter name, then by name and id, so the order is stable. */
    private Comparator<Found> better() {
        return Comparator.comparingInt(Found::score)
                .reversed()
                .thenComparingInt(f -> entries[f.index()].name().length())
                .thenComparing(f -> entries[f.index()].name())
                .thenComparing(f -> entries[f.index()].id());
    }

    /** Higher is better: the score, then the shorter name. */
    private static long key(int score, int nameLength) {
        return ((long) score << 16) | (0xFFFF - Math.min(nameLength, 0xFFFF));
    }

    /**
     * The {@code k} best of a stream of (key, index), in plain arrays: a min-heap whose root is the
     * worst kept, so a better newcomer replaces it. Equal keys: the earlier index is better.
     */
    static final class TopK {
        private final long[] keys;
        private final int[] indexes;
        private int size;

        TopK(int k) {
            keys = new long[k];
            indexes = new int[k];
        }

        int size() {
            return size;
        }

        boolean full() {
            return size == keys.length;
        }

        /** The key of the worst kept (when full). */
        long worstKey() {
            return keys[0];
        }

        /** Offers every one {@code other} keeps; false if any (of either) is left out. */
        boolean offerAll(TopK other) {
            boolean all = true;
            for (int k = 0; k < other.size; k++) all &= offer(other.keys[k], other.indexes[k]);
            return all;
        }

        /** The index of a kept one, in no particular order. */
        int index(int k) {
            return indexes[k];
        }

        /**
         * Keeps it if it is among the best so far; false if it, or the one it replaced, is left
         * out.
         */
        boolean offer(long key, int index) {
            if (size < keys.length) {
                keys[size] = key;
                indexes[size] = index;
                siftUp(size++);
                return true;
            }
            if (worse(keys[0], indexes[0], key, index)) {
                keys[0] = key;
                indexes[0] = index;
                siftDown(0);
            }
            return false;
        }

        /**
         * Whether (ka, ia) is worse than (kb, ib). Indexes may be ~i: compare what they stand for.
         */
        private static boolean worse(long ka, int ia, long kb, int ib) {
            if (ka != kb) return ka < kb;
            return (ia < 0 ? ~ia : ia) > (ib < 0 ? ~ib : ib);
        }

        private void siftUp(int at) {
            while (at > 0) {
                int parent = (at - 1) / 2;
                if (!worse(keys[at], indexes[at], keys[parent], indexes[parent])) return;
                swap(at, parent);
                at = parent;
            }
        }

        private void siftDown(int at) {
            for (; ; ) {
                int worst = at;
                for (int child = 2 * at + 1; child <= 2 * at + 2 && child < size; child++) {
                    if (worse(keys[child], indexes[child], keys[worst], indexes[worst]))
                        worst = child;
                }
                if (worst == at) return;
                swap(at, worst);
                at = worst;
            }
        }

        private void swap(int a, int b) {
            long key = keys[a];
            keys[a] = keys[b];
            keys[b] = key;
            int index = indexes[a];
            indexes[a] = indexes[b];
            indexes[b] = index;
        }
    }

    private SymbolHit hit(Found f) {
        Entry e = entries[f.index()];
        List<Integer> marks = IntStream.of(f.marks()).boxed().toList();
        return new SymbolHit(
                e.id(),
                e.kind(),
                e.name(),
                e.original(),
                e.detail(),
                e.owner(),
                e.classId(),
                marks,
                f.byOriginal());
    }
}
