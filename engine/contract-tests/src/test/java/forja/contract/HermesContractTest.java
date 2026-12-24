package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.HermesFormatException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.HermesContentResult;
import forja.protocol.ReactNative;
import forja.protocol.ResourceContentResult;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
