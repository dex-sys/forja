package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * S2-05's budget on a real APK: under 50 ms a search, with the index already built. Only with
 * {@code FORJA_LARGE_APK} pointing at one (APKs are not in the repository); it prints its times.
 */
class SymbolsOnLargeApkTest {

    @Test
    void searchesALargeApkWithinTheBudget() throws Exception {
        String apk = System.getenv("FORJA_LARGE_APK");
        assumeTrue(apk != null && Files.isRegularFile(Path.of(apk)), "FORJA_LARGE_APK not set");
        try (JadxProject project =
                JadxProject.open(
                        List.of(Path.of(apk)), JadxProject.Options.defaults(), OpenListener.NONE)) {
            long start = System.nanoTime();
            int names = project.symbolCount();
            long indexMs = (System.nanoTime() - start) / 1_000_000;
            System.out.printf(
                    "%d classes, %d names, index built in %d ms%n",
                    project.classCount(), names, indexMs);
            List<String> queries =
                    List.of(
                            "a",
                            "e",
                            "ac",
                            "act",
                            "MainAct",
                            "onCreate",
                            "getView",
                            "mgr",
                            "RoomDb",
                            "xyzzy");
            for (int warm = 0; warm < 3; warm++) {
                for (String q : queries) project.searchSymbols(q, 50, () -> {});
            }
            for (String q : queries) {
                long[] times = new long[7];
                for (int i = 0; i < times.length; i++) {
                    long t = System.nanoTime();
                    project.searchSymbols(q, 50, () -> {});
                    times[i] = System.nanoTime() - t;
                }
                Arrays.sort(times);
                long median = times[times.length / 2] / 1_000_000;
                System.out.printf("%-9s %3d ms%n", q, median);
                assertThat(median).as("median for %s", q).isLessThan(50);
            }
        }
    }
}
