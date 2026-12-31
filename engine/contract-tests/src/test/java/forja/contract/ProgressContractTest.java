package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** How far jadx is, counted from outside (#263): each upgrade of jadx may move what is counted. */
class ProgressContractTest {

    private static final int USED = 40;

    @TempDir Path tmp;

    /** One that calls all the others. */
    private List<Path> app() throws Exception {
        var files = new ArrayList<Path>();
        var calls = new StringBuilder();
        for (int i = 0; i < USED; i++) {
            files.add(
                    Files.writeString(
                            tmp.resolve("U" + i + ".smali"),
                            """
                            .class public Lapp/U%d;
                            .super Ljava/lang/Object;
                            .method public static go()V
                                .registers 1
                                return-void
                            .end method
                            """
                                    .formatted(i)));
            calls.append("    invoke-static {}, Lapp/U").append(i).append(";->go()V\n");
        }
        files.add(
                Files.writeString(
                        tmp.resolve("Main.smali"),
                        """
                        .class public Lapp/Main;
                        .super Ljava/lang/Object;
                        .method public static all()V
                            .registers 1
                        %s    return-void
                        .end method
                        """
                                .formatted(calls)));
        return files;
    }

    @Test
    void openingCountsTheClassesReadAndThoseGoneThrough() throws Exception {
        var told = new ArrayList<Double>();
        var listener =
                new OpenListener() {
                    @Override
                    public void phase(String phase) {}

                    @Override
                    public void progress(double whole) {
                        told.add(whole);
                    }

                    @Override
                    public void checkCancelled() {}
                };
        try (var p = JadxProject.open(app(), JadxProject.Options.defaults(), listener)) {
            assertThat(told).isSorted();
            assertThat(told).allMatch(w -> w > 0 && w < 1);
            // Of the pass that takes the longest: without this it would be left to jadx.
            assertThat(told).filteredOn(w -> w > 0.55 && w <= 0.92).hasSize(USED + 1);
            assertThat(told).contains(0.37, 0.47, 0.94);
            // And what it is worked out for is right.
            assertThat(p.usages("Lapp/U7;->go()V").classes())
                    .extracting(c -> c.id())
                    .containsExactly("Lapp/Main;", "Lapp/U7;");
            int before = told.size();
            p.classCode("Lapp/Main;");
            assertThat(told).hasSize(before);
        }
    }

    @Test
    void aClassCountsThoseItUsesAndThenItself() throws Exception {
        try (var p = JadxProject.open(app(), JadxProject.Options.defaults(), OpenListener.NONE)) {
            try (var watch = p.watch("Lapp/Main;")) {
                assertThat(watch.whole()).isZero();
                assertThat(p.classCode("Lapp/Main;").code()).contains("U39.go();");
                // All but to write it.
                assertThat(watch.whole()).isBetween(0.8, 0.99);
            }
        }
    }

    @Test
    void whoComesBackToAClassUnderWaySeesItWhereItIs() throws Exception {
        try (var p = JadxProject.open(app(), JadxProject.Options.defaults(), OpenListener.NONE)) {
            var left = p.watch("Lapp/Main;");
            left.whole();
            p.classCode("Lapp/Main;");
            double before = left.whole();
            try (var back = p.watch("Lapp/Main;")) {
                assertThat(back.whole()).isBetween(0.8, 0.99);
                // The first is over: it takes nothing from the other.
                left.close();
                assertThat(back.whole()).isBetween(0.8, 0.99);
            }
            assertThat(before).isBetween(0.8, 0.99);
            // Nobody is left: from the beginning.
            try (var anew = p.watch("Lapp/Main;")) {
                assertThat(anew.whole()).isLessThan(0.8);
            }
        }
    }
}
