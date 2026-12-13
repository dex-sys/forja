package forja.contract;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;

/** Opens the smali fixtures of {@code src/test/resources/fixtures}. */
final class Fixtures {
    private Fixtures() {}

    static Path dir() {
        try {
            return Path.of(Fixtures.class.getResource("/fixtures").toURI());
        } catch (URISyntaxException e) {
            throw new IllegalStateException(e);
        }
    }

    static List<Path> smaliFiles() {
        try (Stream<Path> files = Files.walk(dir())) {
            return files.filter(p -> p.toString().endsWith(".smali")).sorted().toList();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static JadxProject open() {
        return open(JadxProject.Options.defaults());
    }

    static JadxProject open(JadxProject.Options options) {
        try {
            return JadxProject.open(smaliFiles(), options, OpenListener.NONE);
        } catch (InputException e) {
            throw new IllegalStateException(e);
        }
    }
}
