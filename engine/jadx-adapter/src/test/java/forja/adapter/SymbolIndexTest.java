package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.NodeKind;
import forja.protocol.SymbolHit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The search of the symbol index (S2-05) agrees with scoring every name, the slow way. */
class SymbolIndexTest {

    private static final List<String> QUERIES =
            List.of("a", "e", "ac", "act", "BarAct", "getView", "mgr", "BuiFac", "ab", "xyzzy");

    /** Every entry scored, the best `limit` of classes then of members, as the search promises. */
    private static List<String> slowWay(List<SymbolIndex.Entry> entries, String query, int limit) {
        record Scored(int index, int score, SymbolIndex.Entry e) {}
        var q = Fuzzy.query(query);
        var classes = new ArrayList<Scored>();
        var members = new ArrayList<Scored>();
        for (int i = 0; i < entries.size(); i++) {
            var e = entries.get(i);
            var m = Fuzzy.match(q, e.name());
            if (m == null && e.original() != null) m = Fuzzy.match(q, e.original());
            if (m == null) continue;
            boolean member =
                    List.of(NodeKind.METHOD, NodeKind.FIELD, NodeKind.CONSTANT).contains(e.kind());
            (member ? members : classes).add(new Scored(i, m.score(), e));
        }
        // Which are kept: score, shorter name, earlier; then shown by score, length, name, id.
        Comparator<Scored> kept =
                Comparator.comparingInt(Scored::score)
                        .reversed()
                        .thenComparingInt(s -> s.e().name().length())
                        .thenComparingInt(Scored::index);
        Comparator<Scored> shown =
                Comparator.comparingInt(Scored::score)
                        .reversed()
                        .thenComparingInt((Scored s) -> s.e().name().length())
                        .thenComparing(s -> s.e().name())
                        .thenComparing(s -> s.e().id());
        var out = new ArrayList<String>();
        for (var list : List.of(classes, members)) {
            var best = list.stream().sorted(kept).limit(limit).sorted(shown).toList();
            for (var s : best) if (out.size() < limit) out.add(s.e().id());
        }
        return out;
    }

    @Test
    void findsWhatScoringEveryNameFinds() {
        var entries = SymbolIndexSpeedTest.madeUpEntries(2_000);
        var index = new SymbolIndex(entries);
        for (String query : QUERIES) {
            for (int limit : new int[] {1, 7, 50}) {
                var expected = slowWay(entries, query, limit);
                for (int parts : new int[] {1, 3, 8}) {
                    var hits = index.search(query, limit, () -> {}, parts).hits();
                    assertThat(hits.stream().map(SymbolHit::id).toList())
                            .as("%s, limit %d, %d parts", query, limit, parts)
                            .isEqualTo(expected);
                }
            }
        }
    }

    @Test
    void saysWhenThereIsMore() {
        var index = new SymbolIndex(SymbolIndexSpeedTest.madeUpEntries(2_000));
        assertThat(index.search("a", 5, () -> {}, 3).more()).isTrue();
        assertThat(index.search("xyzzy", 5, () -> {}, 3).more()).isFalse();
        // Every match fits: no more.
        var few = index.search("BuiFac", 500, () -> {}, 3);
        assertThat(few.hits().size()).isLessThan(500);
        assertThat(few.more()).isFalse();
    }
}
