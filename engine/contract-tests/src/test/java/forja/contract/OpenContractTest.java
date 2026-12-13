package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.NodeKind;
import forja.protocol.OpenPhase;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** {@code project/open}: phases, cancellation and readable errors. */
class OpenContractTest {

    @TempDir Path tmp;

    @Test
    void pinsTheJadxVersion() {
        // Upgrading jadx is a dedicated PR (ADR-0005): this suite must run against the new one.
        assertThat(JadxProject.jadxVersion()).isEqualTo("1.5.6");
    }

    @Test
    void reportsItsPhasesInOrder() throws Exception {
        var phases = new ArrayList<String>();
        try (var p =
                JadxProject.open(
                        Fixtures.smaliFiles(),
                        JadxProject.Options.defaults(),
                        recorder(phases, null))) {
            assertThat(p.classCount()).isPositive();
        }
        assertThat(phases).containsExactly(OpenPhase.LOADING, OpenPhase.INDEXING);
    }

    @Test
    void aCancellationIsNoticedWhenThePhaseEnds() {
        var phases = new ArrayList<String>();
        assertThatThrownBy(() ->
                        JadxProject.open(
                                Fixtures.smaliFiles(),
                                JadxProject.Options.defaults(),
                                recorder(phases, OpenPhase.LOADING)))
                .isInstanceOf(CancellationException.class);
        assertThat(phases).containsExactly(OpenPhase.LOADING);
    }

    @Test
    void opensAJar() throws Exception {
        Path jar = tmp.resolve("lib.jar");
        Files.write(jar, zip("forja/protocol/NodeKind.class", classBytes(NodeKind.class)));
        assertOpensNodeKind(jar);
    }

    @Test
    void opensAnAar() throws Exception {
        byte[] classesJar = zip("forja/protocol/NodeKind.class", classBytes(NodeKind.class));
        Path aar = tmp.resolve("lib.aar");
        Files.write(aar, zip("classes.jar", classesJar));
        assertOpensNodeKind(aar);
    }

    private static void assertOpensNodeKind(Path input) throws InputException {
        try (var p =
                JadxProject.open(
                        List.of(input), JadxProject.Options.defaults(), OpenListener.NONE)) {
            assertThat(p.classCount()).isEqualTo(1);
            assertThat(p.classCode("Lforja/protocol/NodeKind;").code())
                    .contains("public final class NodeKind");
        }
    }

    private static byte[] classBytes(Class<?> cls) throws IOException {
        try (InputStream in = cls.getResourceAsStream(cls.getSimpleName() + ".class")) {
            return in.readAllBytes();
        }
    }

    private static byte[] zip(String entry, byte[] content) throws IOException {
        var bytes = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(bytes)) {
            zip.putNextEntry(new ZipEntry(entry));
            zip.write(content);
            zip.closeEntry();
        }
        return bytes.toByteArray();
    }

    @Test
    void aMissingFileIsReportedByName() {
        assertThatThrownBy(() -> open(tmp.resolve("missing.apk")))
                .isInstanceOf(InputException.class)
                .hasMessage("File not found: missing.apk");
    }

    @Test
    void aFileThatIsNotAnApkIsReportedReadably() throws Exception {
        Path notApk = Files.writeString(tmp.resolve("notes.apk"), "these are not classes\n");
        assertThatThrownBy(() -> open(notApk))
                .isInstanceOf(InputException.class)
                .hasMessage(
                        "notes.apk has no classes or resources: it is not an APK, DEX, JAR or AAR"
                                + " file, or it is damaged.");
    }

    private static void open(Path input) throws InputException {
        JadxProject.open(List.of(input), JadxProject.Options.defaults(), OpenListener.NONE).close();
    }

    /** Records phases; cancels once {@code cancelAfter} has started. */
    private static OpenListener recorder(List<String> phases, String cancelAfter) {
        return new OpenListener() {
            @Override
            public void phase(String phase) {
                phases.add(phase);
            }

            @Override
            public void checkCancelled() {
                if (cancelAfter != null && phases.contains(cancelAfter)) {
                    throw new CancellationException("cancelled by the test");
                }
            }
        };
    }
}
