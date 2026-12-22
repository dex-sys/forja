package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.NodeKind;
import forja.protocol.SymbolHit;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** {@code search/names} with many names (S2-07). */
class GrepTest {

    private static SymbolIndex index(int names, String name) {
        var entries = new ArrayList<SymbolIndex.Entry>();
        for (int i = 0; i < names; i++) {
            entries.add(
                    new SymbolIndex.Entry(
                            "LA;->m" + i, NodeKind.METHOD, name + i, null, "()", "A", "LA;"));
        }
        entries.add(new SymbolIndex.Entry("LZ;", NodeKind.CLASS, "needle", null, null, "", "LZ;"));
        return new SymbolIndex(entries);
    }

    /** The test's time limit interrupts: a search that would take hours ends with it. */
    private static void stopIfTimedOut() {
        if (Thread.currentThread().isInterrupted()) throw new CancellationException();
    }

    @Test
    @Timeout(60)
    void anExpressionSlowOnEveryNameGivesUpOnTheRest() {
        var slow = TextMatcher.compile("(.*a){25}!|needle", true, false, true);
        var r = index(5_000, "a".repeat(30)).grep(slow, 100, id -> 0, GrepTest::stopIfTimedOut);
        assertThat(r.more()).isTrue();
    }

    @Test
    void anOrdinaryExpressionReachesTheLastName() {
        var plain = TextMatcher.compile("^ne+dle$", true, false, true);
        var r = index(300_000, "someOrdinaryName").grep(plain, 100, id -> 0, () -> {});
        assertThat(r.hits()).extracting(SymbolHit::name).isEqualTo(List.of("needle"));
        assertThat(r.more()).isFalse();
    }
}
