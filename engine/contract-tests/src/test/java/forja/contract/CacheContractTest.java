package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.protocol.ClassCodeResult;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

/** Lazy decompilation with a bounded cache. */
class CacheContractTest {

    private static final List<String> CLASSES =
            ClassCodeContractTest.allClasses().filter(id -> !id.contains("$")).toList();

    @Test
    void nothingIsDecompiledUntilAskedFor() {
        try (var p = Fixtures.open()) {
            assertThat(p.cachedClasses()).isZero();
            p.classCode(CLASSES.getFirst());
            assertThat(p.cachedClasses()).isEqualTo(1);
        }
    }

    @Test
    void evictedClassesAreDecompiledAgainIdentically() {
        // A budget of 1 keeps only the last class decompiled.
        try (var p = Fixtures.open(new JadxProject.Options(1, 1))) {
            ClassCodeResult first = p.classCode(CLASSES.get(0));
            p.classCode(CLASSES.get(1));
            p.classCode(CLASSES.get(2));
            assertThat(p.cachedClasses()).isEqualTo(1);

            assertThat(p.classCode(CLASSES.get(0))).isEqualTo(first);
        }
    }

    /**
     * Also pins a race in jadx: decompiling related classes at the same time, it sometimes marks
     * {@code new Outer.Inner()} as the constructor instead of the class (28 rounds in 30 before
     * Annotations normalised it).
     */
    @Test
    void concurrentRequestsGetTheSameCodeAsSequentialOnes() throws Exception {
        List<ClassCodeResult> sequential;
        try (var p = Fixtures.open()) {
            sequential = CLASSES.stream().map(p::classCode).toList();
        }
        try (var p = Fixtures.open();
                var pool = Executors.newFixedThreadPool(8)) {
            List<Callable<ClassCodeResult>> calls =
                    IntStream.range(0, 8 * CLASSES.size())
                            .mapToObj(i ->
                                    (Callable<ClassCodeResult>)
                                            () -> p.classCode(CLASSES.get(i % CLASSES.size())))
                            .toList();
            List<Future<ClassCodeResult>> results = pool.invokeAll(calls);
            for (int i = 0; i < results.size(); i++) {
                assertThat(results.get(i).get()).isEqualTo(sequential.get(i % CLASSES.size()));
            }
        }
    }
}
