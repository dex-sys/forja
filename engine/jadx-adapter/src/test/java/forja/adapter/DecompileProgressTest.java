package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import jadx.api.JadxArgs;
import jadx.core.Jadx;
import jadx.core.dex.visitors.IDexTreeVisitor;
import java.util.ArrayList;
import org.junit.jupiter.api.Test;

class DecompileProgressTest {

    @Test
    void jadxHasThePassesItLooksAtInThatOrder() throws Exception {
        var passes = Jadx.getPassesList(new JadxArgs());
        var shares =
                passes.stream()
                        .map(IDexTreeVisitor::getName)
                        .filter(DecompileProgress.DONE_AFTER::containsKey)
                        .map(DecompileProgress.DONE_AFTER::get)
                        .toList();
        assertThat(shares).hasSameSizeAs(DecompileProgress.DONE_AFTER.keySet()).isSorted();

        var marked = new ArrayList<>(passes);
        new DecompileProgress(marked);
        assertThat(marked).hasSize(passes.size() + shares.size()).containsSubsequence(passes);
        // As jadx goes through the classes to see who uses what.
        assertThat(LoadProgress.oneClass()).isNotNull();
    }
}
