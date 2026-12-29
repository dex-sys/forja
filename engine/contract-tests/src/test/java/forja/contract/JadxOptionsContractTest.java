package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.fixture.FixtureApk;
import forja.protocol.CodeAnnotation;
import forja.protocol.JadxOptions;
import forja.protocol.NoteAnchor;
import forja.protocol.NotePlace;
import forja.protocol.TreeNode;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** What each of the user's jadx options changes (S3-07), and what none of them may change. */
class JadxOptionsContractTest {

    private static final String A = "La/b/a;";
    private static final String BASE = "Lcom/forja/rn/Base;";
    private static final String LOCALS = "Lcom/forja/rn/Locals;";
    private static final String SUM = LOCALS + "->sum(II)I";
    private static final Runnable NEVER = () -> {};

    private static final JadxOptions DEOBFUSCATED = new JadxOptions(true, "info", true);
    private static final List<Path> inputs = new ArrayList<>();

    @BeforeAll
    static void find() throws IOException, URISyntaxException {
        for (String dir : List.of("/options", "/rename", "/notes", "/flow")) {
            Path root = Path.of(JadxOptionsContractTest.class.getResource(dir).toURI());
            try (Stream<Path> files = Files.walk(root)) {
                files.filter(p -> p.toString().endsWith(".smali")).sorted().forEach(inputs::add);
            }
        }
    }

    private static JadxProject open(JadxOptions chosen) throws InputException {
        return open(inputs, chosen);
    }

    private static JadxProject open(List<Path> files, JadxOptions chosen) throws InputException {
        return JadxProject.open(
                files, JadxProject.Options.defaults().with(chosen), OpenListener.NONE);
    }

    private static List<String> ids(JadxProject p, List<TreeNode> nodes) {
        var out = new ArrayList<String>();
        for (TreeNode n : nodes) {
            out.add(n.id());
            if (n.hasChildren()) out.addAll(ids(p, p.children(n.id())));
        }
        return out;
    }

    private static List<String> classes(JadxProject p) {
        List<String> classes =
                ids(p, p.roots()).stream()
                        .filter(id -> id.startsWith("L") && !id.contains("->"))
                        .toList();
        assertThat(classes).contains(A, BASE, LOCALS);
        return classes;
    }

    private static String code(JadxProject p) {
        return p.classCode(A).code();
    }

    /** Without jadx's heading, which says the name it gave too. */
    private static String smali(JadxProject p) {
        String code = p.classSmali(A).code();
        return code.substring(code.indexOf('\n'));
    }

    private static boolean saysDebug(JadxProject p, String id) {
        return p.classCode(id).code().contains("JADX DEBUG");
    }

    static List<JadxOptions> others() {
        return List.of(
                DEOBFUSCATED,
                new JadxOptions(false, "error", true),
                new JadxOptions(false, "debug", true),
                new JadxOptions(false, "info", false),
                new JadxOptions(true, "debug", false));
    }

    @Test
    void theDefaultsRenameNothing() throws InputException {
        try (var project = open(JadxOptions.DEFAULTS)) {
            assertThat(code(project))
                    .contains("package a.b;")
                    .contains("class a {")
                    .contains("public int b;")
                    .contains("public int c(int")
                    .contains("JADX WARN")
                    .doesNotContain("Method not decompiled");
        }
    }

    @Test
    void deobfuscationNamesTheShortOnesButPackagesAndKeepsTheIds() throws InputException {
        try (var plain = open(JadxOptions.DEFAULTS);
                var deobfuscated = open(DEOBFUSCATED)) {
            assertThat(ids(deobfuscated, deobfuscated.roots()))
                    .containsExactlyInAnyOrderElementsOf(ids(plain, plain.roots()));
            assertThat(code(deobfuscated))
                    .contains("package a.b;")
                    .containsPattern("class C\\d+a \\{")
                    .containsPattern("public int f\\d+b;")
                    .containsPattern("public int m\\d+c\\(int")
                    .contains(" knot(");
            assertThat(smali(deobfuscated)).isEqualTo(smali(plain));
        }
    }

    /** The code has {@code m12d(C0002a)}: a list that says {@code m12d(a)} is of another class. */
    @Test
    void theTypesOfASignatureHaveTheirNewNames(@TempDir Path dir) throws Exception {
        Path user =
                Files.writeString(
                        dir.resolve("c.smali"),
                        """
                        .class public La/b/c;
                        .super Ljava/lang/Object;
                        .field public e:[La/b/a;
                        .method public static native d(La/b/a;I)La/b/a;
                        .end method
                        """);
        var files = new ArrayList<>(inputs);
        files.add(user);
        try (var p = open(files, DEOBFUSCATED)) {
            String d = "La/b/c;->d(La/b/a;I)La/b/a;";
            assertThat(p.searchSymbols("d", 200, NEVER).hits())
                    .filteredOn(h -> h.id().equals(d))
                    .singleElement()
                    .satisfies(h -> assertThat(h.detail()).matches("\\(C\\d+a, int\\)"));
            for (TreeNode n : p.children("La/b/c;")) {
                assertThat(n.type()).as(n.id()).matches("C\\d+a(\\[])?");
            }
        }
    }

    /** A project is saved by ids, but its tabs have the names: another opening gives the same. */
    @Test
    void deobfuscationGivesTheSameNamesEachTime() throws InputException {
        try (var one = open(DEOBFUSCATED);
                var two = open(DEOBFUSCATED)) {
            for (String id : classes(one)) {
                assertThat(two.classCode(id).code()).isEqualTo(one.classCode(id).code());
            }
        }
    }

    @Test
    void theNamesOfAFileBesideTheApkAreNotRead(@TempDir Path dir)
            throws IOException, InputException {
        Path input = Files.copy(inputs.getFirst(), dir.resolve("app.smali"));
        Files.writeString(dir.resolve("app.jobf"), "c a.b.a = Planted\n");
        for (JadxOptions chosen : List.of(JadxOptions.DEFAULTS, DEOBFUSCATED)) {
            try (var project = open(List.of(input), chosen)) {
                assertThat(code(project)).contains("class ").doesNotContain("Planted");
            }
        }
        // And none is written.
        try (Stream<Path> files = Files.list(dir)) {
            assertThat(files).hasSize(2);
        }
    }

    @Test
    void theManifestLeadsToAClassWithAGeneratedName(@TempDir Path dir) throws Exception {
        Path resources = Files.createDirectory(dir.resolve("apk"));
        Files.writeString(
                resources.resolve("AndroidManifest.xml"),
                """
                <?xml version="1.0" encoding="utf-8"?>
                <manifest xmlns:android="http://schemas.android.com/apk/res/android" package="a.b">
                    <application>
                        <activity android:name=".a"/>
                    </application>
                </manifest>
                """);
        Path apk = dir.resolve("app.apk");
        FixtureApk.main(
                new String[] {apk.toString(), resources.toString(), "src/test/resources/options"});
        for (JadxOptions chosen : List.of(JadxOptions.DEFAULTS, DEOBFUSCATED)) {
            try (var project = open(List.of(apk), chosen)) {
                var manifest = project.resourceContent("res:AndroidManifest.xml");
                // The name on screen is the one jadx gave, and it leads to the class.
                assertThat(manifest.code().contains("a.b.a\"")).isEqualTo(!chosen.deobfuscation());
                assertThat(manifest.annotations())
                        .extracting(CodeAnnotation::nodeId)
                        .containsExactly(A);
            }
        }
    }

    @Test
    void theLevelOfCommentsSaysMoreOrLess() throws InputException {
        try (var error = open(new JadxOptions(true, "error", true));
                var warn = open(new JadxOptions(true, "warn", true));
                var info = open(DEOBFUSCATED);
                var debug = open(new JadxOptions(true, "debug", true))) {
            assertThat(code(error)).doesNotContain("JADX WARN").doesNotContain("renamed from");
            assertThat(code(warn)).contains("JADX WARN").doesNotContain("renamed from");
            assertThat(code(info)).contains("JADX WARN").contains("renamed from");
            assertThat(classes(info)).noneMatch(id -> saysDebug(info, id));
            assertThat(classes(debug)).anyMatch(id -> saysDebug(debug, id));
        }
    }

    @Test
    void inconsistentCodeIsShownOrLeftOut() throws InputException {
        try (var hidden = open(new JadxOptions(false, "info", false))) {
            // Its name for the option is the one Settings has.
            assertThat(code(hidden))
                    .contains("Method not decompiled")
                    .contains("'Show inconsistent code'");
        }
    }

    @ParameterizedTest
    @MethodSource("others")
    void theNotesFindTheirPlace(JadxOptions chosen) throws InputException {
        try (var before = open(JadxOptions.DEFAULTS);
                var after = open(chosen)) {
            int checked = 0;
            // Not the method the option leaves without code.
            for (String id : List.of(BASE, LOCALS, "Lcom/forja/notes/Notes;")) {
                String code = before.classCode(id).code();
                var anchors = new ArrayList<NoteAnchor>();
                for (int at = 0; at < code.length(); at = code.indexOf('\n', at) + 1) {
                    var anchor = before.noteAnchor(id, "java", at, NEVER);
                    if (anchor != null) anchors.add(anchor);
                    if (code.indexOf('\n', at) < 0) break;
                }
                List<NotePlace> was = before.notePlaces(id, "java", anchors, NEVER);
                List<NotePlace> now = after.notePlaces(id, "java", anchors, NEVER);
                for (int i = 0; i < anchors.size(); i++) {
                    if (was.get(i) == null) continue;
                    assertThat(now.get(i)).as("%s in %s", anchors.get(i), id).isNotNull();
                    checked++;
                }
            }
            assertThat(checked).isGreaterThan(40);
        }
    }

    @ParameterizedTest
    @MethodSource("others")
    void theNamesOfTheUserHold(JadxOptions chosen) throws InputException {
        try (var before = open(JadxOptions.DEFAULTS);
                var after = open(chosen)) {
            String local =
                    before.classCode(LOCALS).annotations().stream()
                            .map(CodeAnnotation::renameId)
                            .filter(id -> id != null && id.startsWith(SUM + "#var:"))
                            .findFirst()
                            .orElseThrow();
            String named = code(after);
            assertThat(after.rename(BASE, "Renamed").refused()).isNull();
            assertThat(after.rename(BASE + "->a()V", "doIt").refused()).isNull();
            assertThat(after.rename(local, "myLocal").refused()).as(local).isNull();
            assertThat(after.classCode(BASE).code()).contains("class Renamed").contains("doIt(");
            assertThat(after.classCode(LOCALS).code()).contains("myLocal");
            // Taken back, a name is again the one the option gave.
            assertThat(after.rename(A + "->c(I)I", "mine").refused()).isNull();
            assertThat(code(after)).contains(" mine(");
            assertThat(after.rename(A + "->c(I)I", null).refused()).isNull();
            assertThat(code(after)).isEqualTo(named);
        }
    }
}
