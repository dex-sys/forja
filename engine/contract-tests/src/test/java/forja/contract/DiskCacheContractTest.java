package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.protocol.JadxOptions;
import forja.protocol.RenameEntry;
import forja.protocol.SearchGroup;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/** The code searched, kept on disk between sessions (S3-08). */
class DiskCacheContractTest {

    private static final String SHA = "ab".repeat(32);
    private static final String P = "Lcom/forja/rn/";
    private static final Runnable NEVER = () -> {};

    /** Every line that is not empty: all the code there is. */
    private static final TextMatcher EVERYTHING = TextMatcher.compile("\\S.*", true, false, true);

    private static final List<Path> inputs = new ArrayList<>();

    @TempDir Path cache;

    @BeforeAll
    static void find() throws IOException, URISyntaxException {
        for (String name : List.of("/rename", "/above")) {
            Path dir = Path.of(DiskCacheContractTest.class.getResource(name).toURI());
            try (Stream<Path> files = Files.walk(dir)) {
                files.filter(p -> p.toString().endsWith(".smali")).sorted().forEach(inputs::add);
            }
        }
    }

    private static JadxProject open(Path folder, JadxOptions jadx) throws Exception {
        var onDisk = folder == null ? null : new JadxProject.OnDisk(folder, SHA);
        return JadxProject.open(
                inputs, JadxProject.Options.defaults().with(jadx).with(onDisk), OpenListener.NONE);
    }

    private JadxProject open() throws Exception {
        return open(cache, JadxOptions.DEFAULTS);
    }

    private static List<SearchGroup> search(JadxProject p) {
        var groups = new ArrayList<SearchGroup>();
        for (int from = 0, total = 1; from < total; ) {
            var r = p.searchText(EVERYTHING, false, from, from + 256, NEVER);
            assertThat(r.failed()).isZero();
            groups.addAll(r.groups());
            from = r.next();
            total = r.total();
        }
        return groups;
    }

    private Path file() {
        return cache.resolve(SHA).resolve("search-text");
    }

    @Test
    void theNextSessionFindsTheSameWithoutDecompiling() throws Exception {
        List<SearchGroup> first;
        try (var p = open()) {
            first = search(p);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
        }
        long size = Files.size(file());
        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(cache)))
                .isEqualTo("rwx------");
        try (var p = open()) {
            assertThat(search(p)).isEqualTo(first);
            assertThat(p.decompiledClasses()).isZero();
        }
        assertThat(Files.size(file())).isEqualTo(size);
        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(file())))
                .isEqualTo("rw-------");
        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(file().getParent())))
                .isEqualTo("rwx------");
    }

    @Test
    void openingAloneReadsNoCodeAndWithoutAFolderNothingIsWritten() throws Exception {
        try (var p = open(null, JadxOptions.DEFAULTS)) {
            search(p);
        }
        try (Stream<Path> files = Files.list(cache)) {
            assertThat(files).isEmpty();
        }
    }

    @Test
    void otherOptionsOfJadxStartAgain() throws Exception {
        try (var p = open()) {
            search(p);
        }
        try (var p = open(cache, new JadxOptions(true, "info", true))) {
            search(p);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
        }
    }

    @Test
    void theSameFileElsewhereStartsAgainAsTheCodeSaysWhereItWas() throws Exception {
        try (var p = open()) {
            search(p);
        }
        Path moved = Files.createDirectories(cache.resolve("moved-to-a-longer-path"));
        var there = new ArrayList<Path>();
        for (Path input : inputs) {
            there.add(Files.copy(input, moved.resolve(input.getFileName())));
        }
        var onDisk = new JadxProject.OnDisk(cache, SHA);
        try (var p =
                JadxProject.open(
                        there, JadxProject.Options.defaults().with(onDisk), OpenListener.NONE)) {
            search(p);
            assertThat(p.decompiledClasses()).isEqualTo(p.classCount());
        }
    }

    @Test
    void twoAtOnceBothSearchAndOnlyTheFirstWrites() throws Exception {
        try (var a = open();
                var b = open()) {
            List<SearchGroup> found = search(b);
            assertThat(search(a)).isEqualTo(found);
        }
        try (var p = open()) {
            search(p);
            assertThat(p.decompiledClasses()).isZero();
        }
    }

    static Stream<Arguments> names() {
        return Stream.of(
                // jadx writes it beside @Override in a class that names it nowhere.
                Arguments.of(
                        "a class above the parent",
                        List.of(new RenameEntry("Lcom/forja/up/Top;", "Zzqq"))),
                Arguments.of("a class", List.of(new RenameEntry(P + "Sub;", "Screen"))),
                Arguments.of(
                        "an inner class", List.of(new RenameEntry(P + "Outer$Inner;", "Part"))),
                Arguments.of("a field", List.of(new RenameEntry(P + "Base;->f:I", "counter"))),
                Arguments.of("a family", List.of(new RenameEntry(P + "Base;->a()V", "apply"))),
                Arguments.of(
                        "a type of a signature", List.of(new RenameEntry(P + "Item;", "Product"))),
                Arguments.of(
                        "a parameter",
                        List.of(new RenameEntry(P + "Locals;->sum(II)I#arg:0", "left"))),
                Arguments.of(
                        "the class of a constant",
                        List.of(new RenameEntry(P + "Config;", "Limits"))),
                Arguments.of(
                        "a constant copied by value",
                        List.of(new RenameEntry(P + "Config;->LIMIT:I", "CEILING"))),
                Arguments.of(
                        "an accessor", List.of(new RenameEntry(P + "Outer;->secret:I", "hidden"))));
    }

    /** The names are never on disk, nor is what they changed read from there. */
    @ParameterizedTest(name = "{0}")
    @MethodSource("names")
    void theNamesOfTheUserAreNeitherLostNorKept(String what, List<RenameEntry> entries)
            throws Exception {
        List<SearchGroup> plain;
        List<SearchGroup> renamed;
        try (var p = open(null, JadxOptions.DEFAULTS)) {
            plain = search(p);
            assertThat(p.setRenames(entries).refused()).isEmpty();
            renamed = search(p);
        }
        assertThat(renamed).isNotEqualTo(plain);

        // Written with the names given from the start, and then one by one.
        try (var p = open()) {
            p.setRenames(entries);
            assertThat(search(p)).isEqualTo(renamed);
        }
        try (var p = open()) {
            assertThat(search(p)).isEqualTo(plain);
            for (RenameEntry e : entries)
                assertThat(p.rename(e.node(), e.name()).refused()).isNull();
            assertThat(search(p)).isEqualTo(renamed);
        }
        // All on disk by now, and read with the names given before the first search, or in between.
        try (var p = open()) {
            p.setRenames(entries);
            assertThat(search(p)).isEqualTo(renamed);
            assertThat(p.decompiledClasses()).isLessThan(p.classCount());
            p.setRenames(List.of());
            assertThat(search(p)).isEqualTo(plain);
        }
        try (var p = open()) {
            for (RenameEntry e : entries) p.rename(e.node(), e.name());
            assertThat(search(p)).isEqualTo(renamed);
            for (RenameEntry e : entries) p.rename(e.node(), null);
            assertThat(search(p)).isEqualTo(plain);
        }
        try (var p = open()) {
            assertThat(search(p)).isEqualTo(plain);
            assertThat(p.decompiledClasses()).isZero();
        }
    }

    @Test
    void aLinkInPlaceOfTheFileOrTheFolderIsNotFollowed() throws Exception {
        Path other = Files.writeString(cache.resolve("other"), "mine");
        Files.createDirectory(file().getParent());
        Files.createSymbolicLink(file(), other);
        try (var p = open()) {
            search(p);
        }
        assertThat(other).hasContent("mine");
        Files.delete(file());
        Files.delete(file().getParent());
        Path elsewhere = Files.createDirectory(cache.resolve("elsewhere"));
        Files.createSymbolicLink(file().getParent(), elsewhere);
        try (var p = open()) {
            search(p);
        }
        try (Stream<Path> files = Files.list(elsewhere)) {
            assertThat(files).isEmpty();
        }
        assertThat(Files.isSymbolicLink(file().getParent())).isTrue();
        assertThat(Files.isRegularFile(other, LinkOption.NOFOLLOW_LINKS)).isTrue();
    }
}
