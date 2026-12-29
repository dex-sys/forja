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
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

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
        build(out, resources, sources, Map.of());
    }

    /** {@code more}: entries of the APK that no file of the disk can have the name of. */
    static void build(Path out, Path resources, List<String> sources, Map<String, byte[]> more)
            throws Exception {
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
            var entries = new TreeMap<String, byte[]>(more);
            entries.put("classes.dex", Files.readAllBytes(dex));
            var table = new ArscBuilder();
            boolean strings = false;
            for (Path file : defaultsFirst(files(resources, ""))) {
                String name = resources.relativize(file).toString().replace('\\', '/');
                // Not files of the APK: their strings go in its resources.arsc.
                Matcher values = VALUES.matcher(name);
                if (values.matches()) {
                    addValues(table, values.group(1) == null ? "" : values.group(1), file);
                    strings = true;
                    continue;
                }
                entries.put(
                        name,
                        name.endsWith(".xml") ? BinaryXml.compile(file) : Files.readAllBytes(file));
            }
            if (strings) entries.put("resources.arsc", table.build("com.forja.strings"));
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

    private static final Pattern VALUES = Pattern.compile("res/values(?:-([^/]*))?/[^/]+\\.xml");

    /**
     * The strings, plurals and string arrays of a values file, their text as the XML has it. A
     * string with a {@code count} makes that many, numbered. The default values are read first, so
     * ids follow their order, which {@code R} relies on.
     */
    private static void addValues(ArscBuilder table, String locale, Path file) throws Exception {
        Element root =
                DocumentBuilderFactory.newInstance()
                        .newDocumentBuilder()
                        .parse(file.toFile())
                        .getDocumentElement();
        for (Element e : children(root)) {
            String name = e.getAttribute("name");
            if (e.getTagName().equals("plurals")) {
                var items = new LinkedHashMap<String, String>();
                children(e).forEach(i -> items.put(i.getAttribute("quantity"), i.getTextContent()));
                table.plural(locale, name, items);
            } else if (e.getTagName().equals("string-array")) {
                table.array(locale, name, children(e).stream().map(Node::getTextContent).toList());
            } else if (e.hasAttribute("count")) {
                for (int i = 0; i < Integer.parseInt(e.getAttribute("count")); i++) {
                    String n = String.format("%03d", i);
                    table.string(locale, name + "_" + n, e.getTextContent() + " " + n);
                }
            } else {
                table.string(locale, name, e.getTextContent());
            }
        }
    }

    private static List<Element> children(Element parent) {
        var out = new ArrayList<Element>();
        for (Node n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
            if (n instanceof Element e) out.add(e);
        }
        return out;
    }

    private static List<Path> defaultsFirst(List<Path> files) {
        return files.stream()
                .sorted(Comparator.comparing(p -> !p.getParent().endsWith("values")))
                .toList();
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
