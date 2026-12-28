package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.protocol.ClassCodeResult;
import forja.protocol.NodeIds;
import forja.protocol.TreeNode;
import forja.protocol.UsagesResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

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
     * outlive the unloading that searches do.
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
            assertThat(CLASSES.stream().map(p::classCode).toList()).isEqualTo(code);
            assertThat(usages).anySatisfy(u -> assertThat(u.classes()).isNotEmpty());
        }
    }

    /**
     * jadx drops what it marked on a class when it loaded the APK each time it unloads it, which is
     * as soon as it is written, and in a sweep (#165): decompiled again, its anonymous classes came
     * out apart and the reasons of the renamed names were gone.
     */
    @ParameterizedTest
    @ValueSource(
            strings = {
                "/fixtures",
                "/calls",
                "/hidden",
                "/rename",
                "/renamed",
                "/overrides",
                "/access"
            })
    void everyClassIsTheSameDecompiledAgain(String dir) throws Exception {
        try (var p = open(dir)) {
            List<String> classes = classes(p);
            assertThat(classes).isNotEmpty();
            List<ClassCodeResult> first = classes.stream().map(p::classCode).toList();
            assertThat(p.cachedClasses()).isEqualTo(1);

            assertThat(classes.stream().map(p::classCode).toList()).isEqualTo(first);

            var nothing = TextMatcher.compile("no such text", false, false, false);
            for (int from = 0; from < classes.size(); ) {
                from = p.searchText(nothing, false, from, classes.size(), () -> {}).next();
            }
            assertThat(classes.stream().map(p::classCode).toList()).isEqualTo(first);
        }
    }

    /** jadx opens up a method for good, and says each step only the first time (#165). */
    @Test
    void whatJadxSaidOfAMethodItOpenedUpIsSaidAgain() throws Exception {
        try (var p = open("/access")) {
            for (int i = 0; i < 3; i++) {
                assertThat(p.classCode("Lcom/forja/access/Shop;").code())
                        .contains("Access modifiers changed from: private")
                        .contains("Access modifiers changed from: package-private");
                p.classCode("Lcom/forja/access/Clerk;"); // out of the cache
            }
        }
    }

    /**
     * A class is also processed as a dependency of others, by other threads, as soon as jadx has
     * unloaded it: with its marks too (#165).
     */
    @ParameterizedTest
    @ValueSource(strings = {"/fixtures", "/access"})
    void everyClassIsTheSameDecompiledAgainByManyAtOnce(String dir) throws Exception {
        try (var p = open(dir);
                var pool = Executors.newFixedThreadPool(8)) {
            List<String> classes = classes(p);
            List<String> first = classes.stream().map(c -> p.classCode(c).code()).toList();
            List<Callable<Integer>> calls =
                    IntStream.range(0, 8)
                            .mapToObj(t ->
                                    (Callable<Integer>)
                                            () -> {
                                                var random = new Random(t);
                                                int others = 0;
                                                for (int n = 0; n < 1_000; n++) {
                                                    int i = random.nextInt(classes.size());
                                                    String code =
                                                            p.classCode(classes.get(i)).code();
                                                    if (!code.equals(first.get(i))) others++;
                                                }
                                                return others;
                                            })
                            .toList();
            for (Future<Integer> others : pool.invokeAll(calls)) {
                assertThat(others.get()).isZero();
            }
        }
    }

    /** What the user reads after a rename is what was there, with the new name. */
    @Test
    void aRenamedClassKeepsItsAnonymousClassInside() {
        try (var p = Fixtures.open()) {
            String before = p.classCode(OUTER).code();
            assertThat(before).contains("new Runnable() {").doesNotContain("AnonymousClass1");

            p.rename(OUTER + "->task()Ljava/lang/Runnable;", "work");

            assertThat(p.classCode(OUTER).code().lines())
                    .filteredOn(l -> !l.contains("/* JADX INFO: renamed from: task"))
                    .isEqualTo(before.replace("task()", "work()").lines().toList());
        }
    }

    private static final String OUTER = "Lcom/forja/fixtures/Outer;";

    /** Swept after every class, and only the last one's code kept. */
    private static JadxProject open(String dir) throws Exception {
        try (Stream<Path> files = Files.walk(Path.of(Fixtures.class.getResource(dir).toURI()))) {
            return JadxProject.open(
                    files.filter(f -> f.toString().endsWith(".smali")).sorted().toList(),
                    new JadxProject.Options(1, 1, 1),
                    OpenListener.NONE);
        }
    }

    /** The top-level classes of the project's tree. */
    private static List<String> classes(JadxProject p) {
        var out = new ArrayList<String>();
        var pending = new ArrayDeque<>(p.roots());
        while (!pending.isEmpty()) {
            TreeNode node = pending.remove();
            if (node.id().startsWith("L")) out.add(node.id());
            else if (!NodeIds.isResource(node.id())) pending.addAll(p.children(node.id()));
        }
        return out;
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
