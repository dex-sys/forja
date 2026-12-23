package forja.fixture;

import com.android.tools.smali.smali.Smali;
import com.android.tools.smali.smali.SmaliOptions;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeMap;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;

/**
 * Builds the fixture APK: the smali fixtures as {@code classes.dex}, plus a few resources written
 * by us. The release pipeline opens it from the packaged app to prove that it decompiles without
 * the network, and the end-to-end tests (S1-11) run their flows on it. The same bytes every build.
 * Usage: {@code FixtureApk <out.apk> <resources dir> <smali dir>...}.
 */
public final class FixtureApk {
    private FixtureApk() {}

    public static void main(String[] args) throws Exception {
        Path out = Path.of(args[0]);
        Path resources = Path.of(args[1]);
        var sources = new ArrayList<String>();
        for (int i = 2; i < args.length; i++) {
            files(Path.of(args[i]), ".smali").forEach(p -> sources.add(p.toString()));
        }
        Path dex = Files.createTempFile("forja-fixtures", ".dex");
        try {
            SmaliOptions options = new SmaliOptions();
            options.outputDexFile = dex.toString();
            options.jobs = 1;
            // invoke-custom (the Lambdas fixture) needs Android 8.0, API 26.
            options.apiLevel = 26;
            if (!Smali.assemble(options, sources)) {
                throw new IllegalStateException("smali could not assemble " + sources);
            }
            var entries = new TreeMap<String, byte[]>();
            entries.put("classes.dex", Files.readAllBytes(dex));
            for (Path file : files(resources, "")) {
                String name = resources.relativize(file).toString().replace('\\', '/');
                entries.put(
                        name,
                        name.endsWith(".xml") ? BinaryXml.compile(file) : Files.readAllBytes(file));
            }
            entries.put("res/drawable/icon.png", icon());
            // Neither text nor a format Forja knows.
            entries.put("assets/data.bin", new byte[] {(byte) 0xC3, 0x28, 0, 1, 2, 3, 4, 5});
            Files.createDirectories(out.toAbsolutePath().getParent());
            try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(out))) {
                for (var e : entries.entrySet()) {
                    ZipEntry entry = new ZipEntry(e.getKey());
                    // A fixed time: the same fixtures give the same bytes.
                    entry.setTimeLocal(LocalDateTime.of(1980, 1, 1, 0, 0));
                    zip.putNextEntry(entry);
                    zip.write(e.getValue());
                    zip.closeEntry();
                }
            }
        } finally {
            Files.deleteIfExists(dex);
        }
    }

    private static List<Path> files(Path dir, String suffix) throws IOException {
        try (Stream<Path> all = Files.walk(dir)) {
            return all.filter(Files::isRegularFile)
                    .filter(p -> p.toString().endsWith(suffix))
                    .sorted()
                    .toList();
        }
    }

    /** A small image drawn here: an anvil, roughly. */
    private static byte[] icon() throws IOException {
        var image = new BufferedImage(32, 32, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = image.createGraphics();
        g.setColor(new Color(0xCC5E4F));
        g.fillRect(4, 8, 24, 8);
        g.fillRect(12, 16, 8, 8);
        g.fillRect(8, 24, 16, 4);
        g.dispose();
        var out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }
}
