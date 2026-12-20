package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The tree's order in the code (S2-20): by line, and the dex's order where lines tie. */
class ByLineTest {

    @Test
    void sortsByLineAndKeepsTheOrderOfTiesAndOfItemsWithoutALine() {
        var lines = Map.of("c", 30, "a", 10, "b", 20, "x", 0, "y", 0, "a2", 10);
        assertThat(PackageTree.byLine(List.of("x", "c", "a", "y", "b", "a2"), lines::get))
                .containsExactly("x", "y", "a", "a2", "b", "c");
    }

    @Test
    void readsEachLineOnce() {
        var asked = new ArrayList<String>();
        var lines = Map.of("c", 3, "b", 2, "a", 1);
        PackageTree.byLine(
                List.of("c", "b", "a"),
                s -> {
                    asked.add(s);
                    return lines.get(s);
                });
        assertThat(asked).containsExactly("c", "b", "a");
    }
}
