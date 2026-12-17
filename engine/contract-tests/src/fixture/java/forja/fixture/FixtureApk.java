package forja.fixture;

import com.android.tools.smali.smali.Smali;
import com.android.tools.smali.smali.SmaliOptions;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Builds an APK from the smali fixtures (S1-12): a zip with nothing but {@code classes.dex}, which
 * is all jadx needs. The release pipeline opens it from the packaged app to prove that it
 * decompiles without the network. Usage: {@code FixtureApk <fixtures dir> <out.apk>}.
 */
public final class FixtureApk {
    private FixtureApk() {}

    public static void main(String[] args) throws IOException {
        Path fixtures = Path.of(args[0]);
        Path out = Path.of(args[1]);
        List<String> sources;
        try (Stream<Path> files = Files.walk(fixtures)) {
            sources =
                    files.filter(p -> p.toString().endsWith(".smali"))
                            .sorted()
                            .map(Path::toString)
                            .toList();
        }
        Path dex = Files.createTempFile("forja-fixtures", ".dex");
        try {
            SmaliOptions options = new SmaliOptions();
            options.outputDexFile = dex.toString();
            options.jobs = 1;
            // invoke-custom (the Lambdas fixture) needs Android 8.0, API 26.
            options.apiLevel = 26;
            if (!Smali.assemble(options, sources)) {
                throw new IllegalStateException("smali could not assemble " + fixtures);
            }
            Files.createDirectories(out.toAbsolutePath().getParent());
            try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(out))) {
                ZipEntry entry = new ZipEntry("classes.dex");
                // A fixed time: the same fixtures give the same bytes.
                entry.setTimeLocal(LocalDateTime.of(1980, 1, 1, 0, 0));
                zip.putNextEntry(entry);
                Files.copy(dex, zip);
                zip.closeEntry();
            }
        } finally {
            Files.deleteIfExists(dex);
        }
    }
}
