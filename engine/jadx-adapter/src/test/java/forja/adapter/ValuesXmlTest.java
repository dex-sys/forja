package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.assertj.core.groups.Tuple;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Reading a values XML (S2-11), which comes from a hostile APK. */
class ValuesXmlTest {

    private final List<Tuple> rows = new ArrayList<>();

    private boolean read(String xml) {
        rows.clear();
        return ValuesXml.read(
                xml,
                100,
                (resource, name, value, cut, kind, line) -> rows.add(tuple(name, value, line)),
                () -> {});
    }

    @Test
    void markupInsideAValueIsKeptAsText() {
        String xml =
                """
                <resources>
                    <string name="a">one <b><i>two</i></b> <font color="red">three</font></string>
                    <string name="b" />
                </resources>
                """;
        assertThat(read(xml)).isTrue();
        assertThat(rows)
                .containsExactly(
                        tuple("a", "one <b><i>two</i></b> <font color=\"red\">three</font>", 2),
                        tuple("b", "", 3));
    }

    @Test
    void noExternalEntityIsRead(@TempDir Path tmp) throws Exception {
        Path secret = Files.writeString(tmp.resolve("secret.txt"), "not yours");
        String xml =
                "<!DOCTYPE resources [<!ENTITY x SYSTEM \""
                        + secret.toUri()
                        + "\">]>\n<resources><string name=\"a\">&x;</string></resources>\n";
        read(xml);
        assertThat(rows).noneMatch(r -> r.toList().toString().contains("not yours"));
    }

    @Test
    void manyEscapedCharactersAreReadWhole() {
        // Java stops at 100,000 entities unless told otherwise.
        String one = "<string name=\"a\">" + "&lt;&amp;".repeat(50) + "</string>\n";
        assertThat(read("<resources>\n" + one.repeat(2_000) + "</resources>")).isTrue();
        assertThat(rows).hasSize(2_000);
    }

    @Test
    void whatComesBeforeAMistakeIsKept() {
        assertThat(read("<resources>\n<string name=\"a\">x</string>\n<string name=")).isFalse();
        assertThat(rows).containsExactly(tuple("a", "x", 2));
    }
}
