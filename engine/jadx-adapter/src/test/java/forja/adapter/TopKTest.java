package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

/** The bounded heap behind symbols/search (S2-05). */
class TopKTest {

    private static List<Integer> kept(SymbolIndex.TopK top) {
        var out = new ArrayList<Integer>();
        for (int k = 0; k < top.size(); k++) out.add(top.index(k));
        return out;
    }

    @Test
    void keepsTheBestKeys() {
        var top = new SymbolIndex.TopK(3);
        long[] keys = {5, 1, 9, 7, 3, 8};
        for (int i = 0; i < keys.length; i++) top.offer(keys[i], i);
        assertThat(kept(top)).containsExactlyInAnyOrder(2, 3, 5); // 9, 7, 8
    }

    @Test
    void onEqualKeysTheEarlierIndexWinsWhateverTheOrder() {
        var top = new SymbolIndex.TopK(2);
        top.offer(4, 9);
        top.offer(4, ~1); // index 1, matched by its original name
        top.offer(4, 5);
        top.offer(4, 0);
        assertThat(kept(top)).containsExactlyInAnyOrder(0, ~1);
    }

    @Test
    void agreesWithSortingOnRandomInput() {
        var random = new Random(7);
        for (int round = 0; round < 50; round++) {
            int k = 1 + random.nextInt(10);
            var top = new SymbolIndex.TopK(k);
            var all = new ArrayList<long[]>();
            for (int i = 0; i < 200; i++) {
                long key = random.nextInt(20);
                top.offer(key, i);
                all.add(new long[] {key, i});
            }
            all.sort((a, b) -> a[0] != b[0] ? Long.compare(b[0], a[0]) : Long.compare(a[1], b[1]));
            var expected = all.subList(0, k).stream().map(a -> (int) a[1]).toList();
            assertThat(kept(top)).containsExactlyInAnyOrderElementsOf(expected);
        }
    }
}
