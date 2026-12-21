package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.CodeAnnotation;
import forja.protocol.FilterNode;
import forja.protocol.NodeKind;
import forja.protocol.Range;
import forja.protocol.ResourceContentResult;
import forja.protocol.ResourceType;
import forja.protocol.TreeNode;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The APK's resources (S2-10): the tree after the packages, and what each kind of file shows. The
 * APK is made here, with the smali fixtures as its classes: a Manifest in text (jadx reads it as it
 * reads a binary one), a layout, an image, a native library, text, JSON, binary data, a file over
 * the limit and a name that tries to climb out of the APK.
 */
class ResourceContractTest {

    private static final String DOG = "Lcom/forja/fixtures/Dog;";
    private static final String SHAPE = "Lcom/forja/other/Shape;";
    private static final String MANIFEST =
            """
            <?xml version="1.0" encoding="utf-8"?>
            <manifest xmlns:android="http://schemas.android.com/apk/res/android"
                package="com.forja.fixtures">
                <application>
                    <activity android:name=".Dog"/>
                    <service android:name="com.forja.other.Shape"/>
                    <receiver android:name=".Missing"/>
                    <meta-data android:name=".Calc"/>
                </application>
            </manifest>
            """;

    @TempDir static Path tmp;
    private static JadxProject project;
    private static byte[] png;

    @BeforeAll
    static void open() throws Exception {
        png = png();
        var files = new LinkedHashMap<String, byte[]>();
        files.put("AndroidManifest.xml", MANIFEST.getBytes(StandardCharsets.UTF_8));
        files.put("res/layout/main.xml", "<LinearLayout/>\n".getBytes(StandardCharsets.UTF_8));
        files.put("res/drawable/icon.png", png);
        files.put("lib/arm64-v8a/libnative.so", new byte[] {0x7f, 'E', 'L', 'F', 0, 0, 1, 2});
        files.put("assets/notes.txt", "hello\n".getBytes(StandardCharsets.UTF_8));
        files.put("assets/conf.json", "{\"a\": 1}\n".getBytes(StandardCharsets.UTF_8));
        files.put("assets/data.bin", new byte[] {(byte) 0xC3, (byte) 0x28, 'a', 'b'});
        files.put("assets/big.txt", "a".repeat((8 << 20) + 1).getBytes(StandardCharsets.UTF_8));
        files.put("assets/../climb.txt", "up\n".getBytes(StandardCharsets.UTF_8));
        Path apk = tmp.resolve("res.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (Map.Entry<String, byte[]> f : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(f.getKey()));
                zip.write(f.getValue());
                zip.closeEntry();
            }
        }
        var inputs = new ArrayList<>(Fixtures.smaliFiles());
        inputs.add(apk);
        project = JadxProject.open(inputs, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        if (project != null) project.close();
    }

    private static byte[] png() throws IOException {
        var image = new BufferedImage(2, 2, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, 0xffcc5e4f);
        var out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private static List<String> names(String nodeId) {
        return project.children(nodeId).stream().map(TreeNode::name).toList();
    }

    @Test
    void theResourcesComeAfterThePackages() {
        List<TreeNode> roots = project.roots();
        assertThat(roots.get(roots.size() - 1))
                .isEqualTo(new TreeNode("res:", NodeKind.RESOURCES, "", true));
        assertThat(roots.subList(0, roots.size() - 1))
                .extracting(TreeNode::kind)
                .doesNotContain(NodeKind.RESOURCES);
    }

    @Test
    void theManifestComesFirstThenTheFoldersThenTheFiles() {
        List<TreeNode> top = project.children("res:");
        assertThat(top.get(0))
                .isEqualTo(
                        new TreeNode(
                                "res:AndroidManifest.xml",
                                NodeKind.FILE,
                                "AndroidManifest.xml",
                                false,
                                null,
                                null,
                                ResourceType.MANIFEST,
                                null));
        assertThat(top)
                .extracting(TreeNode::name, TreeNode::kind)
                .startsWith(tuple("AndroidManifest.xml", NodeKind.FILE))
                .contains(
                        tuple("assets", NodeKind.FOLDER),
                        tuple("lib", NodeKind.FOLDER),
                        tuple("res", NodeKind.FOLDER));
        // Folders count their files, the ones in their subfolders included.
        assertThat(top.stream().filter(n -> n.name().equals("res")).findFirst().orElseThrow())
                .isEqualTo(new TreeNode("res:res/", NodeKind.FOLDER, "res", true, 2));
        assertThat(names("res:res/")).containsExactly("drawable", "layout");
        assertThat(names("res:assets/"))
                .containsExactly("big.txt", "conf.json", "data.bin", "notes.txt");
        assertThat(project.children("res:res/layout/main.xml")).isEmpty();
    }

    @Test
    void noPartOfAPathClimbsOutOfTheApk() {
        var all = new ArrayList<String>();
        collect("res:", all);
        assertThat(all).noneMatch(id -> id.contains("..") || id.contains("//"));
    }

    private static void collect(String id, List<String> out) {
        for (TreeNode n : project.children(id)) {
            out.add(n.id());
            if (n.kind().equals(NodeKind.FOLDER)) collect(n.id(), out);
        }
    }

    @Test
    void theManifestLeadsToItsComponentsClasses() {
        ResourceContentResult r = project.resourceContent("res:AndroidManifest.xml");
        assertThat(r.show()).isEqualTo(ResourceContentResult.SHOW_TEXT);
        assertThat(r.language()).isEqualTo("xml");
        assertThat(r.code()).contains("<activity android:name=\".Dog\"/>");
        assertThat(r.annotations())
                .extracting(a -> r.code().substring(a.start(), a.end()), CodeAnnotation::nodeId)
                .containsExactly(tuple(".Dog", DOG), tuple("com.forja.other.Shape", SHAPE));
        assertThat(r.annotations()).extracting(CodeAnnotation::kind).containsOnly(NodeKind.CLASS);
    }

    @Test
    void xmlIsShownAsText() {
        ResourceContentResult r = project.resourceContent("res:res/layout/main.xml");
        assertThat(r.show()).isEqualTo(ResourceContentResult.SHOW_TEXT);
        assertThat(r.type()).isEqualTo(ResourceType.XML);
        assertThat(r.code()).contains("<LinearLayout");
        assertThat(r.annotations()).isEmpty();
    }

    @Test
    void anImageComesAsItsBytes() {
        ResourceContentResult r = project.resourceContent("res:res/drawable/icon.png");
        assertThat(r.show()).isEqualTo(ResourceContentResult.SHOW_IMAGE);
        assertThat(r.mime()).isEqualTo("image/png");
        assertThat(Base64.getDecoder().decode(r.data())).isEqualTo(png);
        assertThat(r.size()).isEqualTo(png.length);
        assertThat(r.code()).isNull();
    }

    @Test
    void textIsShownAndBinaryIsDescribed() {
        assertThat(project.resourceContent("res:assets/notes.txt"))
                .extracting(
                        ResourceContentResult::show,
                        ResourceContentResult::language,
                        ResourceContentResult::code)
                .containsExactly(ResourceContentResult.SHOW_TEXT, "plain", "hello\n");
        assertThat(project.resourceContent("res:assets/conf.json"))
                .extracting(ResourceContentResult::show, ResourceContentResult::language)
                .containsExactly(ResourceContentResult.SHOW_TEXT, "json");
        // Not UTF-8: described, never shown as text.
        assertThat(project.resourceContent("res:assets/data.bin"))
                .extracting(
                        ResourceContentResult::show,
                        ResourceContentResult::size,
                        ResourceContentResult::code)
                .containsExactly(ResourceContentResult.SHOW_FILE, 4L, null);
        assertThat(project.resourceContent("res:lib/arm64-v8a/libnative.so"))
                .extracting(
                        ResourceContentResult::show,
                        ResourceContentResult::type,
                        ResourceContentResult::size)
                .containsExactly(ResourceContentResult.SHOW_FILE, ResourceType.NATIVE, 8L);
    }

    @Test
    void aFileOverTheLimitIsDescribedNotRead() {
        assertThat(project.resourceContent("res:assets/big.txt"))
                .extracting(
                        ResourceContentResult::show,
                        ResourceContentResult::tooLarge,
                        ResourceContentResult::size,
                        ResourceContentResult::code)
                .containsExactly(ResourceContentResult.SHOW_FILE, true, (8L << 20) + 1, null);
    }

    @Test
    void theFilterFindsFilesAfterTheClasses() {
        var result = project.filter("notes", 100, () -> {});
        assertThat(result.matches()).isEqualTo(1);
        FilterNode resources = result.roots().get(result.roots().size() - 1);
        assertThat(resources.node().id()).isEqualTo("res:");
        FilterNode assets = resources.children().get(0);
        assertThat(assets.node().id()).isEqualTo("res:assets/");
        assertThat(assets.children())
                .extracting(n -> n.node().id(), FilterNode::match)
                .containsExactly(tuple("res:assets/notes.txt", new Range(0, 5)));
        // A path, with a slash: the part of it in the name is marked.
        var byPath = project.filter("layout/ma", 100, () -> {});
        FilterNode res = byPath.roots().get(byPath.roots().size() - 1);
        FilterNode main = res.children().get(0).children().get(0).children().get(0);
        assertThat(main.node().id()).isEqualTo("res:res/layout/main.xml");
        assertThat(main.match()).isEqualTo(new Range(0, 2));
    }

    @Test
    void theFilterSharesItsLimitWithTheClasses() {
        // "o": classes (Dog, Holder, Outer, Root…) and files (conf.json, notes.txt, icon.png…).
        var all = project.filter("o", 1_000, () -> {});
        var few = project.filter("o", 3, () -> {});
        assertThat(few.matches()).isEqualTo(all.matches());
        assertThat(few.truncated()).isTrue();
        assertThat(kept(few.roots())).isEqualTo(3);
    }

    private static int kept(List<FilterNode> nodes) {
        int n = 0;
        for (FilterNode node : nodes) n += (node.match() != null ? 1 : 0) + kept(node.children());
        return n;
    }

    @Test
    void unknownFilesAreRefused() {
        assertThatThrownBy(() -> project.resourceContent("res:res/layout/missing.xml"))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.resourceContent("res:res/layout/"))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.children("res:nowhere/"))
                .isInstanceOf(UnknownNodeException.class);
    }

    @Test
    void aProjectWithoutResourcesHasNoResourcesNode() {
        try (var classes = Fixtures.open()) {
            assertThat(classes.children("res:")).isEmpty();
        }
    }
}
