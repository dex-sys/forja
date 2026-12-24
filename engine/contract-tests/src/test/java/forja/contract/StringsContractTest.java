package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.fixture.ArscBuilder;
import forja.protocol.ResourceStringsResult;
import forja.protocol.StringLocale;
import forja.protocol.StringRow;
import forja.protocol.TreeNode;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The strings table (S2-11): what jadx makes of a {@code resources.arsc} with strings, plurals and
 * arrays in several languages, and the {@code R} classes that name them.
 */
class StringsContractTest {

    private static final String R = "Lcom/forja/strings/R$string;";
    private static final String SCREEN = "Lcom/forja/strings/Screen;";
    private static final String STRINGS = "res:res/values/strings.xml";

    @TempDir static Path tmp;
    private static JadxProject project;

    @BeforeAll
    static void open() throws Exception {
        var table =
                new ArscBuilder()
                        .string("", "app_name", "Forja")
                        .string("", "greeting", "Hello <b>&\"world\"</b>\nit's\\n")
                        .string("", "odd", "a\uFFFFb\u0001c \u202Ed \uD83D\uDE00")
                        .string("", "longest", "x".repeat(9_999) + "\uD83D\uDE00 tail")
                        .string("es", "greeting", "Hola")
                        .string("pt-rBR", "greeting", "Olá")
                        .plural("", "days", ordered("one", "%d day", "other", "%d days"))
                        .plural("es", "days", ordered("other", "%d días"))
                        .array("", "week", List.of("Monday", "Tuesday"));
        Path apk = tmp.resolve("strings.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            zip.putNextEntry(new ZipEntry("resources.arsc"));
            zip.write(table.build("com.forja.strings"));
        }
        project = open(apk);
    }

    private static JadxProject open(Path apk) throws Exception {
        var inputs = new ArrayList<>(smali());
        inputs.add(apk);
        return JadxProject.open(inputs, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    private static List<Path> smali() throws IOException, URISyntaxException {
        Path dir = Path.of(StringsContractTest.class.getResource("/strings").toURI());
        try (Stream<Path> files = Files.walk(dir)) {
            return files.filter(p -> p.toString().endsWith(".smali")).sorted().toList();
        }
    }

    private static Map<String, String> ordered(String... pairs) {
        var out = new LinkedHashMap<String, String>();
        for (int i = 0; i < pairs.length; i += 2) out.put(pairs[i], pairs[i + 1]);
        return out;
    }

    @AfterAll
    static void close() {
        if (project != null) project.close();
    }

    private static ResourceStringsResult strings(String locale) {
        return project.strings(locale, 0, () -> {});
    }

    private static StringRow row(String locale, String name) {
        return strings(locale).strings().stream()
                .filter(r -> r.name().equals(name))
                .findFirst()
                .orElseThrow();
    }

    @Test
    void everyLanguageIsListedTheDefaultFirst() {
        assertThat(strings("").locales())
                .containsExactly(
                        new StringLocale("", 8),
                        new StringLocale("es", 2),
                        new StringLocale("pt-rBR", 1));
        assertThat(strings("es").strings())
                .extracting(StringRow::name, StringRow::value, StringRow::kind)
                .containsExactlyInAnyOrder(
                        tuple("greeting", "Hola", "string"),
                        tuple("days[other]", "%d días", "plural"));
        assertThat(strings("pt-rBR").strings()).extracting(StringRow::value).containsExactly("Olá");
        assertThat(strings("fr").strings()).isEmpty();
    }

    @Test
    void stringsPluralsAndArraysAreOneRowEach() {
        assertThat(strings("").strings())
                .extracting(StringRow::name, StringRow::kind)
                .containsExactlyInAnyOrder(
                        tuple("app_name", "string"),
                        tuple("greeting", "string"),
                        tuple("odd", "string"),
                        tuple("longest", "string"),
                        tuple("days[one]", "plural"),
                        tuple("days[other]", "plural"),
                        tuple("week[0]", "array"),
                        tuple("week[1]", "array"));
    }

    @Test
    void theValueIsTheXmlsTextItsEntitiesReadAndAndroidsEscapesKept() {
        assertThat(row("", "greeting").value())
                .isEqualTo("Hello <b>&\\\"world\\\"</b>\\nit\\'s\\\\n");
        // What XML does not allow does not lose the file; jadx writes the other controls so.
        assertThat(row("", "odd").value()).isEqualTo("a\\uffffb\\1c \u202Ed \uD83D\uDE00");
        assertThat(strings("").unread()).isZero();
    }

    @Test
    void aLongValueIsCutAndSaysSo() {
        StringRow cut = row("", "longest");
        // Never half of the pair at the limit.
        assertThat(cut.value()).isEqualTo("x".repeat(9_999));
        assertThat(cut.cut()).isTrue();
        assertThat(row("", "app_name").cut()).isNull();
    }

    @Test
    void eachRowSaysItsFileAndItsLineThere() {
        for (StringRow r : strings("").strings()) {
            String code = project.resourceContent(r.file()).code();
            String line = code.split("\n")[r.line() - 1];
            String resource = r.name().replaceAll("\\[.*", "");
            if (r.kind().equals("string")) assertThat(line).contains("name=\"" + resource + "\"");
            else assertThat(line).contains("<item");
        }
        assertThat(row("", "greeting").file()).isEqualTo(STRINGS);
        assertThat(row("es", "greeting").file()).isEqualTo("res:res/values-es/strings.xml");
        assertThat(row("", "days[one]").file()).isEqualTo("res:res/values/plurals.xml");
        assertThat(row("", "week[0]").file()).isEqualTo("res:res/values/arrays.xml");
    }

    @Test
    void theFieldOfRFindsWhereAStringIsUsed() {
        // Its field has an obfuscated name: its value is the id.
        String field = row("", "greeting").field();
        assertThat(field).isEqualTo(R + "->a:I");
        assertThat(row("es", "greeting").field()).isEqualTo(field);
        // jadx lists the R class it makes too: it names the field.
        // jadx lists the R class it makes too: it names the field.
        assertThat(project.usages(field).classes()).extracting(TreeNode::id).contains(SCREEN);
        assertThat(row("", "odd").field()).isNull();
    }

    @Test
    void aLongTableComesInSlices() throws Exception {
        var table = new ArscBuilder();
        for (int i = 0; i < 5_001; i++) table.string("", "s" + i, "v" + i);
        Path apk = tmp.resolve("long.apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            zip.putNextEntry(new ZipEntry("resources.arsc"));
            zip.write(table.build("com.forja.strings"));
        }
        try (var big = open(apk)) {
            var first = big.strings("", 0, () -> {});
            assertThat(first.total()).isEqualTo(5_001);
            assertThat(first.strings()).hasSize(5_000);
            assertThat(first.left()).isZero();
            assertThat(big.strings("", 5_000, () -> {}).strings()).hasSize(1);
            assertThat(big.strings("", 9_000, () -> {}).strings()).isEmpty();
        }
    }

    @Test
    void itStopsWhenCancelled() {
        var cancelled = new CancellationException();
        org.assertj.core.api.Assertions.assertThatThrownBy(() ->
                        project.strings(
                                "es",
                                0,
                                () -> {
                                    throw cancelled;
                                }))
                .isSameAs(cancelled);
    }

    @Test
    void anApkWithoutATableHasNoStrings() {
        try (var classes = Fixtures.open()) {
            var result = classes.strings("", 0, () -> {});
            assertThat(result.locales()).isEmpty();
            assertThat(result.strings()).isEmpty();
        }
    }
}
