package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.SearchTextResult;
import jadx.core.dex.nodes.ClassNode;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** A class jadx cannot generate comes back as a stack trace: it is not code (S2-07). */
class FailedClassTest {

    /** Compiled with the tests, and opened as a .class file. */
    static class Sample {
        String text = "needle";
    }

    @TempDir Path tmp;

    private JadxProject open() throws Exception {
        Path file = tmp.resolve("Sample.class");
        try (InputStream in = getClass().getResourceAsStream("FailedClassTest$Sample.class")) {
            Files.write(file, in.readAllBytes());
        }
        return JadxProject.open(List.of(file), JadxProject.Options.defaults(), OpenListener.NONE);
    }

    /** A field without a type: jadx fails to write the class. */
    private static ClassNode broken(JadxProject project) throws Exception {
        var field = JadxProject.class.getDeclaredField("tree");
        field.setAccessible(true);
        ClassNode cls = ((PackageTree) field.get(project)).topLevel().getFirst();
        cls.getFields().getFirst().updateType(null);
        return cls;
    }

    private static SearchTextResult search(JadxProject project, String query) {
        var matcher = TextMatcher.compile(query, true, false, false);
        return project.searchText(matcher, false, 0, 10, () -> {});
    }

    @Test
    void theTraceIsNeitherSearchedNorKept() throws Exception {
        try (var project = open()) {
            broken(project);
            for (int round = 1; round <= 2; round++) {
                // "Exception" is in the trace jadx gives for the code.
                var r = search(project, "Exception");
                assertThat(r.failed()).isEqualTo(1);
                assertThat(r.groups()).isEmpty();
                assertThat(project.decompiledClasses()).isEqualTo(round);
            }
        }
    }

    @Test
    void theTraceOfAClassTheUserOpenedIsNotSearchedEither() throws Exception {
        try (var project = open()) {
            ClassNode cls = broken(project);
            var id = Ids.of(cls);
            assertThat(project.classCode(id).code()).contains("Exception");
            var r = search(project, "Exception");
            assertThat(r.failed()).isEqualTo(1);
            assertThat(r.groups()).isEmpty();
        }
    }

    @Test
    void aClassThatGeneratesIsNotFailed() throws Exception {
        try (var project = open()) {
            var r = search(project, "needle");
            assertThat(r.failed()).isZero();
            assertThat(r.groups()).hasSize(1);
        }
    }
}
