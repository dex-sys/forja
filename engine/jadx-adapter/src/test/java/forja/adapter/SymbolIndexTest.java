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
        // Members keep up to half the limit (as many as there are, if fewer); classes come first.
        int forMembers = Math.min(members.size(), limit / 2);
        int forClasses = Math.min(classes.size(), limit - forMembers);
        var out = new ArrayList<String>();
        classes.stream()
                .sorted(kept)
                .limit(forClasses)
                .sorted(shown)
                .forEach(s -> out.add(s.e().id()));
        members.stream()
                .sorted(kept)
                .limit(limit - out.size())
                .sorted(shown)
                .forEach(s -> out.add(s.e().id()));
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
    void manyClassesDoNotHideAMemberCalledExactlyThat() {
        var entries = new ArrayList<SymbolIndex.Entry>();
        for (int i = 0; i < 80; i++) {
            String id = "Lp/Runner" + i + ";";
            entries.add(
                    new SymbolIndex.Entry(id, NodeKind.CLASS, "Runner" + i, null, null, "p", id));
        }
        entries.add(
                new SymbolIndex.Entry(
                        "Lp/Task;->run()V",
                        NodeKind.METHOD,
                        "run",
                        null,
                        "()",
                        "p.Task",
                        "Lp/Task;"));
        var result = new SymbolIndex(entries).search("run", 50, () -> {});
        assertThat(result.hits()).hasSize(50);
        assertThat(result.hits().getLast().id()).isEqualTo("Lp/Task;->run()V");
        assertThat(result.hits().subList(0, 49)).allMatch(h -> h.kind().equals(NodeKind.CLASS));
        assertThat(result.more()).isTrue();
    }

    private static SymbolIndex.Entry named(String name, String original) {
        String id = "Lp/" + name + ";";
        return new SymbolIndex.Entry(id, NodeKind.CLASS, name, original, null, "p", id);
    }

    @Test
    void findsLookAlikesByTypingLatinLettersAfterTheExactName() {
        String cyrillic = "Main\u0410ctivity"; // Cyrillic capital A
        var index = new SymbolIndex(List.of(named(cyrillic, null), named("MainActivity", null)));
        for (String query : List.of("MainActivity", "mainact")) {
            var hits = index.search(query, 50, () -> {}).hits();
            assertThat(hits.stream().map(SymbolHit::name).toList())
                    .as(query)
                    .containsExactly("MainActivity", cyrillic);
            assertThat(hits.get(1).marks()).isEqualTo(hits.get(0).marks());
        }
        // Typing the Cyrillic letter finds only the name that has it.
        assertThat(index.search("n\u0410c", 50, () -> {}).hits())
                .extracting(SymbolHit::name)
                .containsExactly(cyrillic);
        // With the other one kept, there is still more.
        assertThat(index.search("MainActivity", 1, () -> {}).more()).isTrue();
    }

    @Test
    void findsALookAlikeOriginalName() {
        var index = new SymbolIndex(List.of(named("C0001a", "\u0410pp")));
        var hit = index.search("App", 50, () -> {}).hits().getFirst();
        assertThat(hit.byOriginal()).isTrue();
        assertThat(hit.marks()).containsExactly(0, 1, 2);
    }

    @Test
    void membersKeepUpToHalfTheLimit() {
        assertThat(SymbolIndex.classShare(50, 80, 1)).isEqualTo(49);
        assertThat(SymbolIndex.classShare(50, 80, 300)).isEqualTo(25);
        assertThat(SymbolIndex.classShare(50, 3, 300)).isEqualTo(3); // members get the other 47
        assertThat(SymbolIndex.classShare(1, 5, 5)).isEqualTo(1); // half of 1 is none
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
