package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.adapter.TextMatcher;
import forja.protocol.ClassCodeResult;
import forja.protocol.UsagesResult;
import java.util.ArrayList;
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
     * Forja does not keep jadx's usage graph (#34): what jadx copied of it into its nodes must
     * outlive the unloading that searches do. Outer's code is left out: decompiled again, jadx no
     * longer inlines its anonymous class, with the graph kept or not.
     */
    @Test
    void usagesAndCodeAreTheSameAfterASweep() {
        var symbols = new ArrayList<>(CLASSES);
        symbols.add("Lcom/forja/fixtures/Calc;->add(II)I");
        symbols.add("Lcom/forja/fixtures/Config$Level;->LOW:Lcom/forja/fixtures/Config$Level;");
        // Swept after every class, and only the last one's code kept.
        try (var p = Fixtures.open(new JadxProject.Options(1, 1, 1))) {
            List<ClassCodeResult> code = CLASSES.stream().map(p::classCode).toList();
            List<UsagesResult> usages = symbols.stream().map(p::usages).toList();
            var nothing = TextMatcher.compile("no such text", false, false, false);
            for (int from = 0; from < CLASSES.size(); ) {
                from = p.searchText(nothing, false, from, CLASSES.size(), () -> {}).next();
            }

            assertThat(symbols.stream().map(p::usages).toList()).isEqualTo(usages);
            assertThat(comparable(CLASSES.stream().map(p::classCode).toList()))
                    .isEqualTo(comparable(code));
            assertThat(usages).anySatisfy(u -> assertThat(u.classes()).isNotEmpty());
        }
    }

    /**
     * The code but for Outer's, and for why jadx renamed something: decompiling a class again it no
     * longer says.
     */
    private static List<String> comparable(List<ClassCodeResult> results) {
        return results.stream()
                .filter(r -> !r.classId().equals("Lcom/forja/fixtures/Outer;"))
                .map(r -> r.code().replaceAll(", reason: [^\\n]*?(?= \\*/)", ""))
                .toList();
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
