package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.fixture.ArscBuilder;
import forja.fixture.BinaryXml;
import forja.protocol.NodeKind;
import forja.protocol.ResourceContentResult;
import forja.protocol.TreeNode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/**
 * Small resources whose text or paths would be huge (RNF-18): the project goes on working without
 * them. Each would take gigabytes, or hours, with no limit.
 */
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class OversizedResourcesTest {

    private static final String LONG = "x".repeat(1_000_000);

    @TempDir Path tmp;

    @Test
    void aTableThatRepeatsALongStringIsLeftOut() throws Exception {
        byte[] table =
                new ArscBuilder()
                        .array("", "many", Collections.nCopies(20_000, LONG))
                        .build("com.forja.fixtures");
        assertThat(table).hasSizeLessThan(3_000_000);
        try (var p = open(Map.of("resources.arsc", table, "assets/a.txt", text("hello")))) {
            assertThat(p.filter("a.txt", 10, () -> {}).matches()).isEqualTo(1);
            assertThat(p.children("res:")).extracting(TreeNode::name).contains("resources.arsc");
            assertThat(p.resourceContent("res:resources.arsc").tooLarge()).isTrue();
            searchesTheCode(p);
        }
    }

    /** The name of a type is written with each of its values. */
    @Test
    void aTableThatRepeatsALongNameIsLeftOut() throws Exception {
        var builder = new ArscBuilder().stringType("t".repeat(20_000));
        for (int i = 0; i < 5_000; i++) builder.string("", "s" + i, "v");
        try (var p = open(Map.of("resources.arsc", builder.build("com.forja.fixtures")))) {
            assertThat(p.children("res:")).extracting(TreeNode::name).contains("resources.arsc");
            assertThat(p.resourceContent("res:resources.arsc").tooLarge()).isTrue();
            searchesTheCode(p);
        }
    }

    /** The names add up to more than fits, though each is within its own limit. */
    @Test
    void aTableWhoseNamesTogetherAreTooLongDoesNotStopTheOpening() throws Exception {
        var builder = new ArscBuilder().stringType("t".repeat(4_000));
        for (int i = 0; i < 300_000; i++) builder.string("", "s" + i, "v");
        try (var p = open(Map.of("resources.arsc", builder.build("com.forja.fixtures")))) {
            assertThat(p.resourceContent("res:resources.arsc").tooLarge()).isTrue();
            searchesTheCode(p);
        }
    }

    /** jadx keeps the last name of an id, and a second package can give it a longer one. */
    @Test
    void aSecondPackageWithTheSameIdsCountsToo() throws Exception {
        var small = new ArscBuilder();
        var large = new ArscBuilder().stringType("t".repeat(4_000));
        for (int i = 0; i < 300_000; i++) {
            small.string("", "s" + i, "v");
            large.string("", "s" + i, "v");
        }
        byte[] table =
                ArscBuilder.joined(
                        small.build("com.forja.fixtures"), large.build("com.forja.fixtures"));
        try (var p = open(Map.of("resources.arsc", table))) {
            assertThat(p.resourceContent("res:resources.arsc").tooLarge()).isTrue();
            searchesTheCode(p);
        }
    }

    /** jadx joins it to the name of each of its values before the project is open. */
    @Test
    void aTableWithAVeryLongTypeNameDoesNotStopTheOpening() throws Exception {
        var builder = new ArscBuilder().stringType("t".repeat(1_000_000));
        for (int i = 0; i < 5_000; i++) builder.string("", "s" + i, "v");
        byte[] table = builder.build("com.forja.fixtures");
        assertThat(table).hasSizeLessThan(3_000_000);
        try (var p = open(Map.of("resources.arsc", table, "assets/a.txt", text("hello")))) {
            assertThat(p.filter("a.txt", 10, () -> {}).matches()).isEqualTo(1);
            assertThat(p.resourceContent("res:resources.arsc").tooLarge()).isTrue();
            searchesTheCode(p);
        }
    }

    @Test
    void aManifestThatRepeatsALongStringIsTooLarge() throws Exception {
        byte[] manifest = BinaryXml.repeating("manifest", LONG, 20_000);
        assertThat(manifest).hasSizeLessThan(4_000_000);
        byte[] layout = BinaryXml.repeating("LinearLayout", "a", 1);
        try (var p = open(Map.of("AndroidManifest.xml", manifest, "res/layout/a.xml", layout))) {
            ResourceContentResult shown = p.resourceContent("res:AndroidManifest.xml");
            assertThat(shown.tooLarge()).isTrue();
            assertThat(shown.code()).isNull();
            searchesTheCode(p);
            // The one after it is not written as if it were inside.
            assertThat(p.resourceContent("res:res/layout/a.xml").code())
                    .containsPattern("^<\\?xml [^>]*>\\s*<LinearLayout>\\s*<item value=\"a\"/>");
        }
    }

    /** What is read of a file counts too, though none of it is written. */
    @Test
    void aManifestWhoseStringsAreAllTheSameLongOneIsTooLarge() throws Exception {
        byte[] manifest = BinaryXml.pooling("manifest", LONG, 5_000);
        assertThat(manifest).hasSizeLessThan(3_000_000);
        try (var p = open(Map.of("AndroidManifest.xml", manifest))) {
            assertThat(p.resourceContent("res:AndroidManifest.xml").tooLarge()).isTrue();
            searchesTheCode(p);
        }
    }

    /** Each within the limit, and together far from it. */
    @Test
    void manyTablesShareOneLimit() throws Exception {
        byte[] table =
                new ArscBuilder()
                        .array("", "many", Collections.nCopies(40, LONG))
                        .build("com.forja.fixtures");
        var files = new LinkedHashMap<String, byte[]>();
        for (int i = 0; i < 40; i++) files.put("assets/" + i + ".arsc", table);
        try (var p = open(files)) {
            long left =
                    p.children("res:assets/").stream()
                            .filter(n -> p.resourceContent(n.id()).tooLarge())
                            .count();
            assertThat(left).isGreaterThan(35);
            searchesTheCode(p);
        }
    }

    @Test
    void aManifestWithNoTagClosedIsReadAtOnce() throws Exception {
        byte[] manifest = text("<manifest " + "<service <manifest ".repeat(400_000));
        try (var p = open(Map.of("AndroidManifest.xml", manifest))) {
            assertThat(p.resourceContent("res:AndroidManifest.xml").code()).startsWith("<manifest");
            searchesTheCode(p);
        }
    }

    @Test
    void aTypeNamedWithSlashesIsOneFile() throws Exception {
        byte[] table =
                new ArscBuilder()
                        .stringType("a/".repeat(2_000) + "a")
                        .string("", "hello", "Hello")
                        .build("com.forja.fixtures");
        try (var p = open(Map.of("resources.arsc", table))) {
            List<TreeNode> values = p.children("res:res/values/");
            assertThat(values).hasSize(1);
            assertThat(values.getFirst().kind()).isEqualTo(NodeKind.FILE);
            assertThat(p.resourceContent(values.getFirst().id()).code()).contains(">Hello<");
            assertThat(p.filter("a_a", 10, () -> {}).matches()).isEqualTo(1);
            searchesTheCode(p);
        }
    }

    private static void searchesTheCode(JadxProject p) {
        var dog = TextMatcher.compile("Dog", false, false, false);
        // In slices of a time: the first may not get to it.
        int from = 0;
        while (true) {
            var slice = p.searchText(dog, false, from, 1_000, () -> {});
            if (!slice.groups().isEmpty()) return;
            assertThat(slice.next()).as("found by the end").isLessThan(slice.total());
            from = slice.next();
        }
    }

    private static byte[] text(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }

    private JadxProject open(Map<String, byte[]> files) throws Exception {
        Path apk = tmp.resolve("res.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (var f : new LinkedHashMap<>(files).entrySet()) {
                zip.putNextEntry(new ZipEntry(f.getKey()));
                zip.write(f.getValue());
                zip.closeEntry();
            }
        }
        var inputs = new ArrayList<>(Fixtures.smaliFiles());
        inputs.add(apk);
        return JadxProject.open(inputs, JadxProject.Options.defaults(), OpenListener.NONE);
    }
}
