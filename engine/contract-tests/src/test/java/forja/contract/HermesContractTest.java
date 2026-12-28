package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.entry;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.HermesFormatException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.adapter.UnknownNodeException;
import forja.protocol.CallNode;
import forja.protocol.HermesContentResult;
import forja.protocol.ReactNative;
import forja.protocol.ResourceContentResult;
import forja.protocol.SearchGroup;
import forja.protocol.SearchTextResult;
import forja.protocol.UsagePlace;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * React Native and Hermes (S3-14): what jadx gives of an APK's entries, on which the detection and
 * the reading of a bundle rest.
 */
class HermesContractTest {

    private static final String BUNDLE = "assets/index.android.bundle";
    private static final String NODE = "res:" + BUNDLE;

    @TempDir Path tmp;

    private JadxProject open(Map<String, byte[]> entries) throws Exception {
        Path apk = Files.createTempFile(tmp, "rn", ".apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (var e : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(e.getKey()));
                zip.write(e.getValue());
            }
        }
        return JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE);
    }

    private static byte[] sample() throws IOException {
        // The adapter's test sample is also the fixture's bundle.
        return Files.readAllBytes(Path.of("src/fixture/hermes-apk/assets/index.android.bundle"));
    }

    private static byte[] text(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static Map<String, byte[]> entries(String name, byte[] content) {
        var entries = new LinkedHashMap<String, byte[]>();
        entries.put("assets/notes.txt", text("notes"));
        entries.put(name, content);
        return entries;
    }

    @Test
    void aHermesBundleIsDetectedShownAndRead() throws Exception {
        try (var project = open(entries(BUNDLE, sample()))) {
            assertThat(project.reactNative())
                    .isEqualTo(new ReactNative(NODE, ReactNative.HERMES, 96));
            ResourceContentResult content = project.resourceContent(NODE);
            assertThat(content.show()).isEqualTo(ResourceContentResult.SHOW_HERMES);
            assertThat(content.code()).isNull();

            HermesContentResult read = project.hermes(NODE, 0, () -> {});
            assertThat(read.version()).isEqualTo(96);
            assertThat(read.functionRows()).isEqualTo(read.functions().size());
            assertThat(read.functions()).extracting(f -> f.get(0)).contains("openVault");
            assertThat(read.strings())
                    .contains(List.of("https://api.example.test/v1/login", false));
            assertThat(project.hermes(NODE, read.stringRows(), () -> {}).strings()).isEmpty();
        }
    }

    // --- Search (S2-07) --------------------------------------------------------------------------

    private static SearchTextResult search(JadxProject project, String query, boolean regex) {
        var matcher = TextMatcher.compile(query, false, false, regex);
        return project.searchText(matcher, true, 0, 100, () -> {});
    }

    /** {@code strings 3: the text shown[what is marked]}. */
    private static List<String> places(SearchTextResult found) {
        return found.groups().stream()
                .flatMap(g -> g.places().stream())
                .map(p ->
                        p.table()
                                + " "
                                + p.text()
                                + "["
                                + p.text().substring(p.from(), p.to())
                                + "]")
                .toList();
    }

    @Test
    void aSearchFindsTheStringsAndTheFunctions() throws Exception {
        try (var project = open(entries(BUNDLE, sample()))) {
            SearchTextResult found = search(project, "OPENVAULT", false);
            assertThat(found.failed()).isZero();
            assertThat(found.groups())
                    .singleElement()
                    .satisfies(g -> {
                        assertThat(g.node().id()).isEqualTo(NODE);
                        assertThat(g.count()).isEqualTo(g.places().size());
                    });
            assertThat(places(found))
                    .containsExactly(
                            "strings openVault[openVault]", "functions openVault[openVault]");
            // Each says the row of its table.
            HermesContentResult read = project.hermes(NODE, 0, () -> {});
            for (UsagePlace p : found.groups().getFirst().places()) {
                var rows = p.table().equals(UsagePlace.STRINGS) ? read.strings() : read.functions();
                assertThat(rows.get(p.line()).getFirst()).isEqualTo("openVault");
            }
            assertThat(places(search(project, "api\\.\\w+", true)))
                    .containsExactly("strings https://api.example.test/v1/login[api.example]");
            assertThat(search(project, "no such thing", false).groups()).isEmpty();
        }
    }

    @Test
    void aSearchThatFindsTooManyRowsStillShowsFunctions() throws Exception {
        try (var project = open(entries(BUNDLE, many(300, 200)))) {
            SearchGroup group = search(project, "name", false).groups().getFirst();
            assertThat(group.count()).isEqualTo(500);
            assertThat(group.places()).hasSize(100);
            assertThat(group.places()).filteredOn(p -> p.table().equals("strings")).hasSize(50);
            assertThat(group.places()).filteredOn(p -> p.table().equals("functions")).hasSize(50);
        }
    }

    @Test
    void aSearchCanBeCancelledInsideAHermesFile() throws Exception {
        try (var project = open(entries(BUNDLE, many(20_000, 10)))) {
            search(project, "warm", false); // the file is kept: what is cancelled is the search
            var looks = new AtomicInteger();
            assertThatThrownBy(() ->
                            project.searchText(
                                    TextMatcher.compile("nothing", false, false, false),
                                    true,
                                    0,
                                    100,
                                    () -> {
                                        if (looks.incrementAndGet() == 10) {
                                            throw new CancellationException();
                                        }
                                    }))
                    .isInstanceOf(CancellationException.class);
            assertThat(looks).hasValue(10);
        }
    }

    @Test
    void aDamagedBundleCountsAsNotSearched() throws Exception {
        byte[] cut = java.util.Arrays.copyOf(sample(), 200);
        try (var project = open(entries(BUNDLE, cut))) {
            SearchTextResult found = search(project, "notes", false);
            assertThat(found.failed()).isEqualTo(1);
            assertThat(found.groups())
                    .extracting(g -> g.node().id())
                    .containsExactly("res:assets/notes.txt");
        }
    }

    @Test
    void aBundleOfPlainJavaScriptIsSearchedAsText() throws Exception {
        try (var project = open(entries(BUNDLE, text("var a;\nvar vault = 1;\n")))) {
            assertThat(search(project, "vault", false).groups().getFirst().places())
                    .extracting(UsagePlace::line, UsagePlace::text, UsagePlace::table)
                    .containsExactly(tuple(2, "var vault = 1;", null));
        }
    }

    /**
     * A Hermes file of version 96 with {@code strings} strings {@code name0…} and {@code functions}
     * functions named as the first ones.
     */
    private static byte[] many(int strings, int functions) {
        var texts = new StringBuilder();
        var table = new int[strings];
        for (int i = 0; i < strings; i++) {
            String name = "name" + i;
            table[i] = texts.length() << 1 | name.length() << 24;
            texts.append(name);
        }
        byte[] storage = texts.toString().getBytes(StandardCharsets.ISO_8859_1);
        int size = 128 + functions * 16 + 4 + strings * 4 + storage.length;
        var out = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
        out.putLong(0x1F1903C103BC1FC6L).putInt(96).position(32);
        out.putInt(size).putInt(0).putInt(functions).putInt(1).putInt(0).putInt(strings);
        out.putInt(0).putInt(storage.length).position(128);
        for (int i = 0; i < functions; i++) out.putInt(1 << 25).putInt(i << 15).putInt(0).putInt(0);
        out.putInt(strings);
        for (int entry : table) out.putInt(entry);
        return out.put(storage).array();
    }

    // --- The call graphs (S2-18, S2-19) ----------------------------------------------------------

    private static final String MODULE = "Lcom/forja/reactnative/VaultModule;";

    private static Map<String, List<String>> notes(List<CallNode> nodes) {
        return nodes.stream()
                .filter(n -> n.classId().equals(MODULE) && !n.kind().equals("constructor"))
                .collect(Collectors.toMap(CallNode::name, CallNode::notes));
    }

    @Test
    void theCallGraphsSayWhereJavaPassesToJavaScript() throws Exception {
        List<Path> smali;
        try (var files = Files.walk(Path.of("src/fixture/hermes-smali"))) {
            smali = files.filter(f -> f.toString().endsWith(".smali")).sorted().toList();
        }
        try (var project =
                JadxProject.open(smali, JadxProject.Options.defaults(), OpenListener.NONE)) {
            var cls = project.classCalls(MODULE, () -> {}).nodes();
            assertThat(notes(cls))
                    .containsOnly(
                            entry("openVault", List.of("fromJavaScript")),
                            entry("echo", List.of("fromJavaScript", "toJavaScript")),
                            entry("lock", List.of("toJavaScript")),
                            entry("refresh", List.of("toJavaScript")),
                            entry("getName", List.of()));

            // The graph around a function says the same.
            List<String> ids =
                    cls.stream().filter(n -> n.classId().equals(MODULE)).map(CallNode::id).toList();
            var around = project.methodCalls(ids, null, false, 10, () -> {}).nodes();
            assertThat(notes(around)).isEqualTo(notes(cls));
        }
    }

    /**
     * With what React Native generates, and without its bridge: as its apps are made since 0.76.
     */
    @Test
    void theCallGraphsKnowTheNewDesignToo() throws Exception {
        List<Path> smali;
        try (var files = Files.list(Path.of("src/test/resources/react-native"))) {
            smali = files.sorted().toList();
        }
        try (var project =
                JadxProject.open(smali, JadxProject.Options.defaults(), OpenListener.NONE)) {
            var nodes = project.classCalls("Lcom/forja/rn/Vault;", () -> {}).nodes();
            Map<String, List<String>> notes =
                    nodes.stream()
                            .filter(n -> n.classId().startsWith("Lcom/forja/rn/"))
                            .filter(n -> !n.kind().equals("constructor"))
                            .collect(Collectors.toMap(CallNode::name, CallNode::notes));
            assertThat(notes)
                    .containsOnly(
                            entry("openSafe", List.of("fromJavaScript")),
                            entry("send", List.of("toJavaScript")),
                            entry("run", List.of("toJavaScript")),
                            entry("log", List.of()));
        }
    }

    @Test
    void aFileReadInPartIsSaidToBeSearchedInPart() throws Exception {
        try (var project = open(entries(BUNDLE, many(200_001, 1)))) {
            SearchTextResult found = search(project, "no such thing", false);
            assertThat(found.groups()).isEmpty();
            assertThat(found.partial()).isEqualTo(1);
            assertThat(found.failed()).isZero();
        }
        try (var project = open(entries(BUNDLE, sample()))) {
            assertThat(search(project, "vault", false).partial()).isZero();
        }
    }

    @Test
    void aLargeBinaryNamedBundleIsNotOneThatFailed() throws Exception {
        byte[] unity = java.util.Arrays.copyOf(text("UnityFS"), 9_000_000);
        try (var project = open(entries("assets/level1.bundle", unity))) {
            assertThat(search(project, "notes", false).failed()).isZero();
        }
        byte[] large = text("var a = 1;\n".repeat(900_000));
        try (var project = open(entries("assets/level1.bundle", large))) {
            assertThat(search(project, "notes", false).failed()).isEqualTo(1);
        }
    }

    @Test
    void plainJavaScriptIsTextAsBefore() throws Exception {
        try (var project = open(entries(BUNDLE, text("var a = 'ñ';\n".repeat(100))))) {
            assertThat(project.reactNative())
                    .isEqualTo(new ReactNative(NODE, ReactNative.JAVASCRIPT, null));
            assertThat(project.resourceContent(NODE).show())
                    .isEqualTo(ResourceContentResult.SHOW_TEXT);
            assertThatThrownBy(() -> project.hermes(NODE, 0, () -> {}))
                    .isInstanceOf(HermesFormatException.class);
        }
    }

    @Test
    void anotherFormatIsSaidToBeUnknown() throws Exception {
        byte[] ramBundle = {(byte) 0xE5, (byte) 0xD1, 0x0B, (byte) 0xFB, 1, 0, 0, 0};
        try (var project = open(entries(BUNDLE, ramBundle))) {
            assertThat(project.reactNative())
                    .isEqualTo(new ReactNative(NODE, ReactNative.UNKNOWN, null));
        }
    }

    @Test
    void anotherBundleCountsOnlyIfItIsHermes() throws Exception {
        try (var project = open(entries("assets/app/main.hbc", sample()))) {
            assertThat(project.reactNative())
                    .isEqualTo(new ReactNative("res:assets/app/main.hbc", "hermes", 96));
        }
        try (var project = open(entries("assets/web/main.bundle", text("var a;")))) {
            assertThat(project.reactNative()).isNull();
        }
    }

    @Test
    void theLibraryAloneSaysThereIsNoBundle() throws Exception {
        try (var project = open(entries("lib/arm64-v8a/libreactnative.so", new byte[] {1}))) {
            assertThat(project.reactNative()).isEqualTo(new ReactNative(null, null, null));
        }
    }

    @Test
    void aDamagedBundleSaysWhyAndTheProjectGoesOn() throws Exception {
        byte[] cut = java.util.Arrays.copyOf(sample(), 200);
        try (var project = open(entries(BUNDLE, cut))) {
            assertThatThrownBy(() -> project.hermes(NODE, 0, () -> {}))
                    .isInstanceOf(HermesFormatException.class)
                    .hasMessageContaining("cut short");
            assertThat(project.resourceContent("res:assets/notes.txt").code()).isEqualTo("notes");
            assertThatThrownBy(() -> project.hermes("res:assets/no", 0, () -> {}))
                    .isInstanceOf(UnknownNodeException.class);
        }
    }

    @Test
    void aFileOverTheLimitIsNotRead() throws Exception {
        // Random after the start: jadx drops an entry that shrinks like a zip bomb.
        byte[] huge = new byte[64_000_001];
        new java.util.Random(14).nextBytes(huge);
        System.arraycopy(sample(), 0, huge, 0, sample().length);
        try (var project = open(entries(BUNDLE, huge))) {
            assertThatThrownBy(() -> project.hermes(NODE, 0, () -> {}))
                    .hasMessage("too large to read");
        }
    }
}
