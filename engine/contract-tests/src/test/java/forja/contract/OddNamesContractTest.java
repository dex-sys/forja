package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.FilterNode;
import forja.protocol.Range;
import forja.protocol.SymbolHit;
import forja.protocol.TreeNode;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The names jadx is told to keep or rename (S2-21), in classes, packages, methods, fields and inner
 * classes. Written here with escapes: no file of the repo holds characters that cannot be seen.
 */
class OddNamesContractTest {

    /** A character of each group that is renamed, and that a dex file can hold. */
    private static final List<String> RENAMED =
            List.of(
                    "\u00ad", // format
                    "\u2066", // bidi isolate
                    "\u0301", // Mn
                    "\u0903", // Mc
                    "\u20dd", // Me
                    "\u05d0", // Hebrew
                    "\u06e5\u06e1", // Arabic
                    "\u0378", // unassigned
                    "\ue000", // private use
                    "\u3164", // hangul fillers
                    "\uffa0",
                    "\u115f",
                    "\u1160");

    private static final String PKG = "com/forja/odd/";
    private static JadxProject project;

    @TempDir static Path dir;

    @BeforeAll
    static void open() throws IOException, InputException {
        var files = new ArrayList<Path>();
        for (int i = 0; i < RENAMED.size(); i++) {
            String odd = RENAMED.get(i);
            files.add(write("c" + i, PKG + "K" + i + odd + "z", "m" + i + odd, "f" + i + odd));
        }
        // Kept: in a package, a class, an inner class and their members.
        files.add(write("keep", "com/forja/\u0440kg/K\u0435ep", "r\u0435ad", "v\u0430lue"));
        files.add(write("inner", "com/forja/\u0440kg/K\u0435ep$Inn\u0435r", "go", "n"));
        files.add(write("pkg", "com/forja/p\u00adkg/InHiddenPackage", "go", "n"));
        // A clash: what is left of the renamed name is the other class's name.
        files.add(write("twin1", PKG + "Twin", "go", "n"));
        files.add(write("twin2", PKG + "Tw\u00adin", "go", "n"));
        // Java does not allow an inner class named as its outer one: jadx's reason stays.
        files.add(write("same", PKG + "S\u0430me", "go", "n"));
        files.add(write("same2", PKG + "S\u0430me$S\u0430me", "go", "n"));
        // Nothing left once stripped: a name of jadx's making, not a bare "C".
        files.add(write("hebrew", PKG + "\u05d0\u05d1", "go", "n"));
        // A parameter and a local named in the debug info.
        files.add(
                Files.writeString(
                        dir.resolve("debug.smali"),
                        ".class public Lcom/forja/odd/Debug;\n"
                                + ".super Ljava/lang/Object;\n"
                                + ".method public static twice(I)I\n"
                                + "    .registers 2\n"
                                + "    .param p0, \"a\u202eb\"\n"
                                + "    add-int v0, p0, p0\n"
                                + "    .local v0, \"r\u0435s\":I\n"
                                + "    add-int v0, v0, v0\n"
                                + "    return v0\n"
                                + ".end method\n"));
        // An override: both get the same name.
        files.add(write("base", PKG + "Base", "run\u2066", "n"));
        files.add(write("sub", PKG + "Sub", PKG + "Base", "run\u2066", "n"));
        // U+0130 is one char, and two once lowercased as a whole text.
        files.add(write("dotted", PKG + "\u0130\u0130Zeta", "go", "n"));
        Path apk = dir.resolve("assets.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            zip.putNextEntry(new ZipEntry("assets/\u0130\u0130kappa.txt"));
            zip.closeEntry();
        }
        files.add(apk);
        project = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
    }

    private static Path write(String file, String cls, String method, String field)
            throws IOException {
        return write(file, cls, "java/lang/Object", method, field);
    }

    private static Path write(String file, String cls, String sup, String method, String field)
            throws IOException {
        String smali =
                ".class public L"
                        + cls
                        + ";\n"
                        + ".super L"
                        + sup
                        + ";\n"
                        + ".field public "
                        + field
                        + ":I\n"
                        + ".method public constructor <init>()V\n"
                        + "    .registers 1\n"
                        + "    invoke-direct {p0}, L"
                        + sup
                        + ";-><init>()V\n"
                        + "    return-void\n"
                        + ".end method\n"
                        + ".method public "
                        + method
                        + "()V\n"
                        + "    .registers 1\n"
                        + "    return-void\n"
                        + ".end method\n";
        return Files.writeString(dir.resolve(file + ".smali"), smali);
    }

    private static List<SymbolHit> all() {
        var hits = new ArrayList<SymbolHit>();
        for (String query : List.of("k", "m", "f", "r", "t", "i", "g", "v", "n", "b", "s", "c")) {
            hits.addAll(project.searchSymbols(query, 500, () -> {}).hits());
        }
        return hits.stream().distinct().toList();
    }

    private static boolean ascii(String s) {
        return s.chars().allMatch(c -> c >= 32 && c <= 126);
    }

    @Test
    void theFilterMarksTheLettersTypedWhateverTheirLowercaseLength() {
        assertThat(matches(project.filter("zeta", 100, () -> {}).roots()))
                .containsExactly(new Range(2, 6));
        assertThat(matches(project.filter("kappa", 100, () -> {}).roots()))
                .containsExactly(new Range(2, 7));
    }

    private static List<Range> matches(List<FilterNode> nodes) {
        var out = new ArrayList<Range>();
        for (FilterNode n : nodes) {
            if (n.match() != null) out.add(n.match());
            out.addAll(matches(n.children()));
        }
        return out;
    }

    @Test
    void everyGroupIsRenamedAndKeepsItsOriginalName() {
        var hits = all();
        for (String odd : RENAMED) {
            var renamed =
                    hits.stream()
                            .filter(h -> h.original() != null && h.original().contains(odd))
                            .toList();
            assertThat(renamed)
                    .as("U+%04X", odd.codePointAt(0))
                    .extracting(SymbolHit::kind)
                    .contains("class", "method", "field");
            assertThat(renamed).allMatch(h -> ascii(h.name()));
        }
    }

    @Test
    void readableNamesAreKept() {
        String outer = "Lcom/forja/\u0440kg/K\u0435ep;";
        assertThat(project.classCode(outer).code())
                .contains("package com.forja.\u0440kg;")
                .contains("class K\u0435ep")
                .contains("class Inn\u0435r")
                .contains("void r\u0435ad()")
                .contains("int v\u0430lue");
    }

    @Test
    void aHiddenPackageAndAClashAreRenamed() {
        assertThat(project.classCode("Lcom/forja/p\u00adkg/InHiddenPackage;").code())
                .doesNotContain("\u00ad;")
                .containsPattern("package com\\.forja\\.p\\d{3}pkg;");
        var twins =
                project.children("pkg:com.forja.odd").stream()
                        .map(TreeNode::name)
                        .filter(n -> n.contains("Tw"))
                        .toList();
        assertThat(twins).doesNotHaveDuplicates().allMatch(OddNamesContractTest::ascii);
        assertThat(twins).hasSize(2);
    }

    @Test
    void jadxsOwnReasonsStillApply() {
        assertThat(project.classCode("Lcom/forja/odd/S\u0430me;").code())
                .contains("class S\u0430me")
                .doesNotContain("class S\u0430me {\n        public class S\u0430me ");
        var hebrew =
                all().stream()
                        .filter(h -> "\u05d0\u05d1".equals(h.original()))
                        .map(SymbolHit::name)
                        .toList();
        assertThat(hebrew).singleElement().asString().matches("C\\d{4}");
    }

    @Test
    void localsAndParametersFromTheDebugInfoStayAscii() {
        // jadx takes only printable ASCII names from it, whatever the renames: pinned here.
        String code = project.classCode("Lcom/forja/odd/Debug;").code();
        assertThat(code).contains("twice(int ");
        assertThat(code.substring(code.indexOf("class Debug")))
                .matches(rest -> rest.chars().allMatch(c -> c == '\n' || (c >= 32 && c < 127)));
    }

    @Test
    void anOverrideKeepsOneName() {
        var names =
                all().stream()
                        .filter(h -> "run\u2066".equals(h.original()))
                        .collect(Collectors.toMap(SymbolHit::id, SymbolHit::name, (a, b) -> a))
                        .values()
                        .stream()
                        .toList();
        assertThat(names).hasSize(2);
        assertThat(names.get(0)).isEqualTo(names.get(1));
    }
}
