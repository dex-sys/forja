package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.protocol.SearchGroup;
import forja.protocol.SearchTextResult;
import forja.protocol.SymbolHit;
import forja.protocol.SymbolSearchResult;
import forja.protocol.TreeNode;
import forja.protocol.UsagePlace;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CancellationException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/**
 * {@code search/names} and {@code search/text} (S2-07), on the smali fixtures with a few resources
 * whose Manifest makes {@code com.forja.other} the app's package.
 */
class SearchContractTest {

    private static final String PKG = "Lcom/forja/fixtures/";
    private static final String SHAPE = "Lcom/forja/other/Shape;";
    private static final String MANIFEST =
            """
            <?xml version="1.0" encoding="utf-8"?>
            <manifest xmlns:android="http://schemas.android.com/apk/res/android"
                package="com.forja.other">
                <application android:label="needle">
                    <activity android:name=".Shape"/>
                </application>
            </manifest>
            """;

    /** Matches the declaration of every class. */
    private static final String ANY_CLASS = "class |interface |enum ";

    @TempDir static Path tmp;
    private static List<Path> inputs;
    private static JadxProject project;

    @BeforeAll
    static void open() throws Exception {
        var files = new LinkedHashMap<String, String>();
        files.put("assets/z.json", "{\"needle\": 1}\n");
        files.put("res/layout/main.xml", "<LinearLayout needle=\"needle\"/>\n");
        files.put("assets/big.txt", "a".repeat(8_000_001));
        files.put("assets/b.txt", "nothing\r\n  the needle here\r\nold\rmac\r");
        files.put("assets/data.bin", "needle");
        files.put("AndroidManifest.xml", MANIFEST.replace("\n", "\r\n"));
        Path apk = tmp.resolve("search.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (Map.Entry<String, String> f : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(f.getKey()));
                zip.write(f.getValue().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        inputs = new ArrayList<>(Fixtures.smaliFiles());
        inputs.add(apk);
        project = open(500);
    }

    private static JadxProject open(int sweepEvery) throws Exception {
        return JadxProject.open(
                inputs, new JadxProject.Options(4, 16_000_000, sweepEvery), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        if (project != null) project.close();
    }

    private static TextMatcher literal(String query) {
        return TextMatcher.compile(query, false, false, false);
    }

    private static TextMatcher regex(String query) {
        return TextMatcher.compile(query, true, false, true);
    }

    /** All the files, in one: an answer may stop before the end for having taken long. */
    private static SearchTextResult resources(JadxProject p, TextMatcher matcher) {
        var groups = new ArrayList<SearchGroup>();
        int failed = 0;
        SearchTextResult r;
        int from = 0;
        do {
            r = p.searchText(matcher, true, from, from + 256, () -> {});
            assertThat(r.next()).isGreaterThan(from);
            from = r.next();
            groups.addAll(r.groups());
            failed += r.failed();
        } while (from < r.total());
        return new SearchTextResult(groups, r.next(), r.total(), failed, 0);
    }

    /** The whole of a scope, asked for as the app does: {@code slice} items, then from next. */
    private static List<SearchGroup> all(
            JadxProject p, TextMatcher matcher, boolean resources, int slice) {
        var groups = new ArrayList<SearchGroup>();
        int from = 0;
        int total;
        do {
            SearchTextResult r = p.searchText(matcher, resources, from, from + slice, () -> {});
            total = r.total();
            assertThat(r.next()).isGreaterThan(from).isLessThanOrEqualTo(from + slice);
            for (SearchGroup g : r.groups()) assertThat(g.index()).isBetween(from, r.next() - 1);
            groups.addAll(r.groups());
            from = r.next();
        } while (from < total);
        return groups;
    }

    private static List<String> ids(List<SearchGroup> groups) {
        return groups.stream().map(g -> g.node().id()).toList();
    }

    @Test
    void theSlicesCoverEveryClassOnce() {
        List<SearchGroup> groups = all(project, regex(ANY_CLASS), false, 3);
        assertThat(groups).hasSize(project.classCount());
        assertThat(groups)
                .extracting(SearchGroup::index)
                .containsExactlyElementsOf(
                        java.util.stream.IntStream.range(0, project.classCount()).boxed().toList());
        assertThat(ids(groups)).doesNotHaveDuplicates();

        int total = project.classCount();
        var past = project.searchText(regex(ANY_CLASS), false, total, total + 5, () -> {});
        assertThat(past).isEqualTo(new SearchTextResult(List.of(), total, total, 0, 0));
        var last = project.searchText(regex(ANY_CLASS), false, total - 1, total + 5, () -> {});
        assertThat(last.next()).isEqualTo(total);
        assertThat(last.groups()).hasSize(1);
    }

    @Test
    void theAppsOwnClassesComeFirstThenItsFamilyThenTheRest() {
        List<String> order = ids(all(project, regex(ANY_CLASS), false, 256));
        assertThat(order.getFirst()).isEqualTo(SHAPE); // com.forja.other, the Manifest's
        assertThat(order.get(1)).startsWith(PKG); // com.forja, the same family
        assertThat(order.getLast()).isEqualTo("LRoot;"); // the default package
        assertThat(order.subList(1, order.size() - 1))
                .allSatisfy(id -> assertThat(id).startsWith(PKG));
    }

    /**
     * The classes are opened first, so the search reads the very code the app has: decompiling a
     * class again may give another text (a comment of a renamed member loses its reason).
     */
    @Test
    void theOffsetsPointAtTheMatchInTheClassCode() throws Exception {
        try (var p = open(500)) {
            var codes = new java.util.HashMap<String, String>();
            for (String id : ids(all(project, regex(ANY_CLASS), false, 256))) {
                codes.put(id, p.classCode(id).code());
            }
            assertPlacesIn(all(p, literal("string"), false, 256), codes);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
        }
    }

    private static void assertPlacesIn(List<SearchGroup> groups, Map<String, String> codes) {
        assertThat(groups).isNotEmpty();
        for (SearchGroup g : groups) {
            String code = codes.get(g.node().id());
            String[] lines = code.split("\n", -1);
            assertThat(g.count()).isEqualTo(g.places().size());
            for (UsagePlace p : g.places()) {
                assertThat(code.substring(p.start(), p.end())).isEqualToIgnoringCase("string");
                assertThat(p.text().substring(p.from(), p.to())).isEqualToIgnoringCase("string");
                assertThat(lines[p.line() - 1].strip()).isEqualTo(p.text());
            }
        }
    }

    @Test
    void anItemSendsAHundredPlacesAndCountsThemAll() {
        SearchGroup g =
                all(project, regex("."), false, 256).stream()
                        .filter(x -> x.count() > 100)
                        .findFirst()
                        .orElseThrow();
        assertThat(g.places()).hasSize(100);
        assertThat(g.count()).isGreaterThan(g.places().size());
    }

    @Test
    void theResourcesAreSearchedManifestFirstThenByPath() {
        var r = resources(project, literal("needle"));
        assertThat(r.total()).isEqualTo(5); // data.bin is of no kind that holds text
        assertThat(r.next()).isEqualTo(5);
        assertThat(r.failed()).isEqualTo(1); // big.txt is over the limit
        assertThat(r.groups())
                .extracting(g -> g.node().id(), SearchGroup::count)
                .containsExactly(
                        tuple("res:AndroidManifest.xml", 1),
                        tuple("res:assets/b.txt", 1),
                        tuple("res:assets/z.json", 1),
                        tuple("res:res/layout/main.xml", 2));
        for (SearchGroup g : r.groups()) {
            String code = project.resourceContent(g.node().id()).code();
            for (UsagePlace p : g.places()) {
                assertThat(code.substring(p.start(), p.end())).isEqualTo("needle");
                assertThat(p.text().substring(p.from(), p.to())).isEqualTo("needle");
            }
        }
        assertThat(r.groups().get(1).places().getFirst())
                .extracting(UsagePlace::line, UsagePlace::text)
                .containsExactly(2, "the needle here");
    }

    @Test
    void offsetsInResourcesCountALineBreakAsOne() {
        String code = project.resourceContent("res:assets/b.txt").code();
        assertThat(code).isEqualTo("nothing\n  the needle here\nold\nmac\n");
        var r = resources(project, literal("mac"));
        assertThat(r.groups()).hasSize(1);
        assertThat(r.groups().getFirst().places().getFirst())
                .extracting(UsagePlace::start, UsagePlace::line, UsagePlace::text)
                .containsExactly(code.indexOf("mac"), 4, "mac");
        var manifest = project.resourceContent("res:AndroidManifest.xml");
        assertThat(manifest.code()).doesNotContain("\r");
        assertThat(manifest.annotations())
                .extracting(a -> manifest.code().substring(a.start(), a.end()))
                .containsExactly(".Shape");
    }

    @Test
    void whatJadxCannotDecodeIsFailedNotSearched(@TempDir Path dir) throws Exception {
        // A binary XML with an element and no strings to name it, which is no table either.
        byte[] bad = {
            3, 0, 8, 0, 44, 0, 0, 0, // the XML header
            2, 1, 16, 0, 36, 0, 0, 0, 1, 0, 0, 0, -1, -1, -1, -1, // start of an element
            -1, -1, -1, -1, 0, 0, 0, 0, 20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0
        };
        Path apk = dir.resolve("bad.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (String name : List.of("res/layout/bad.xml", "resources.arsc")) {
                zip.putNextEntry(new ZipEntry(name));
                zip.write(bad);
                zip.closeEntry();
            }
        }
        try (var p =
                JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE)) {
            // "Error" and "jadx" are in the trace jadx gives for a text.
            var r = resources(p, regex("Error|jadx"));
            assertThat(r.total()).isEqualTo(2);
            assertThat(r.failed()).isEqualTo(2);
            assertThat(r.groups()).isEmpty();
        }
    }

    @Test
    void anAnswerStopsAtAThousandPlacesAndTheNextOneGoesOn(@TempDir Path dir) throws Exception {
        Path apk = dir.resolve("many.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (int i = 0; i < 40; i++) {
                zip.putNextEntry(new ZipEntry("assets/f%02d.txt".formatted(i)));
                zip.write("needle\n".repeat(100).getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        try (var p =
                JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE)) {
            var first = p.searchText(literal("needle"), true, 0, 256, () -> {});
            assertThat(first.total()).isEqualTo(40);
            assertThat(first.next()).isLessThanOrEqualTo(10);
            assertThat(all(p, literal("needle"), true, 256)).hasSize(40);
        }
    }

    private static List<String> names(String query, boolean regex, int limit) {
        var matcher = TextMatcher.compile(query, false, false, regex);
        return project.searchNames(matcher, limit, () -> {}).hits().stream()
                .map(SymbolHit::id)
                .toList();
    }

    @Test
    void namesAreTextNotFuzzyClassesFirstInTheSearchOrder() {
        assertThat(names("Clc", false, 500)).isEmpty();
        // Classes of the app's package first, then by name, then the members likewise.
        assertThat(names("^(Shape|Dog|Root)$", true, 500))
                .containsExactly(SHAPE, PKG + "Dog;", "LRoot;");
        assertThat(names("inner", false, 500))
                .startsWith(PKG + "Outer$Inner;")
                .contains(PKG + "Holder;->inner:" + PKG + "Outer$Inner;");
        SymbolHit hit = project.searchNames(literal("nne"), 500, () -> {}).hits().getFirst();
        assertThat(hit.marks()).containsExactly(1, 2, 3);
        assertThat(hit.byOriginal()).isFalse();
    }

    @Test
    void aRenamedNameIsFoundByItsOriginal() {
        SymbolSearchResult r = project.searchNames(regex("^do$"), 500, () -> {});
        assertThat(r.hits())
                .isNotEmpty()
                .allSatisfy(h -> {
                    assertThat(h.original()).isEqualTo("do");
                    assertThat(h.name()).isNotEqualTo("do");
                    assertThat(h.byOriginal()).isTrue();
                    assertThat(h.marks()).containsExactly(0, 1);
                });
    }

    @Test
    void theNamesLimitIsSharedBetweenClassesAndMembers() {
        var matcher = literal("e");
        var r = project.searchNames(matcher, 4, () -> {});
        assertThat(r.hits()).hasSize(4);
        assertThat(r.more()).isTrue();
        assertThat(r.hits().get(0).id()).doesNotContain("->");
        assertThat(r.hits().get(3).id()).contains("->");
        assertThat(project.searchNames(literal("zzqq"), 4, () -> {}))
                .isEqualTo(new SymbolSearchResult(List.of(), false));
    }

    @Test
    void searchingNeitherEvictsNorFillsTheCacheAndDecompilesOnce() throws Exception {
        try (var p = open(500)) {
            var open = p.classCode(PKG + "Calc;");
            assertThat(p.cachedClasses()).isEqualTo(1);

            var first = all(p, literal("return"), false, 256);
            assertThat(p.cachedClasses()).isEqualTo(1);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
            // Without a sweep, jadx keeps the classes it needed along the way.
            assertThat(p.processedClasses()).isPositive();

            assertThat(all(p, literal("return"), false, 7)).isEqualTo(first);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
            assertThat(p.classCode(PKG + "Calc;")).isEqualTo(open);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
        }
    }

    @Test
    void theSweepUnloadsTheClassesAndLeavesTheAnswersRight() throws Exception {
        String add = PKG + "Calc;->add(II)I";
        String inner = PKG + "Outer$Inner;";
        try (var swept = open(1);
                var fresh = open(1_000_000)) {
            all(swept, regex(ANY_CLASS), false, 256);
            assertThat(swept.processedClasses()).isZero();

            var tops = ids(all(fresh, regex(ANY_CLASS), false, 256));
            for (String id : tops) {
                assertThat(swept.classCode(id)).isEqualTo(fresh.classCode(id));
                assertThat(swept.classSmali(id)).isEqualTo(fresh.classSmali(id));
                assertThat(swept.children(id)).isEqualTo(fresh.children(id));
            }
            assertThat(swept.usagesIn(add, PKG + "Calc;"))
                    .isEqualTo(fresh.usagesIn(add, PKG + "Calc;"));
            assertThat(swept.usagesIn(inner, PKG + "Holder;"))
                    .isEqualTo(fresh.usagesIn(inner, PKG + "Holder;"));
            assertThat(swept.usages(inner).classes().stream().map(TreeNode::id))
                    .containsExactlyElementsOf(
                            fresh.usages(inner).classes().stream().map(TreeNode::id).toList());
            assertThat(swept.processedClasses()).isZero(); // usagesIn swept after itself
        }
    }

    @Test
    @Timeout(value = 60, unit = TimeUnit.SECONDS)
    void searchesSweepingWhileClassesAreOpenedAllAnswer() throws Exception {
        try (var p = open(1);
                var pool = Executors.newFixedThreadPool(8)) {
            var expected = all(project, literal("return"), false, 256);
            List<String> classes = ids(all(project, regex(ANY_CLASS), false, 256));
            var calls = new ArrayList<Callable<Object>>();
            for (int i = 0; i < 40; i++) {
                String id = classes.get(i % classes.size());
                if (i % 2 == 0) calls.add(() -> all(p, literal("return"), false, 2));
                else calls.add(() -> p.classCode(id));
            }
            for (var result : pool.invokeAll(calls)) {
                Object value = result.get();
                // Lines, not offsets: which decompile of a class is read may differ.
                if (value instanceof List<?> groups) {
                    assertThat(lines(groups)).isEqualTo(lines(expected));
                }
            }
        }
    }

    private static List<String> lines(List<?> groups) {
        return groups.stream()
                .map(SearchGroup.class::cast)
                .flatMap(g -> g.places().stream().map(p -> g.node().id() + " " + p.text()))
                .toList();
    }

    @Test
    void aCancelledSearchStops() {
        org.assertj.core.api.Assertions.assertThatThrownBy(() ->
                        project.searchText(
                                literal("a"),
                                false,
                                0,
                                5,
                                () -> {
                                    throw new CancellationException();
                                }))
                .isInstanceOf(CancellationException.class);
    }
}
