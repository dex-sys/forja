package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import org.junit.jupiter.api.Test;

/** Fuzzy matching for "go to class or symbol" (S2-05). */
class FuzzyTest {

    private static Fuzzy.Match match(String query, String name) {
        Fuzzy.Query q = Fuzzy.query(query);
        if (!Fuzzy.mayMatch(q, Fuzzy.maskOf(name))) return null;
        return Fuzzy.match(q, name);
    }

    private static String marked(String query, String name) {
        var m = match(query, name);
        if (m == null) return null;
        var out = new StringBuilder(name);
        for (int i = m.marks().length - 1; i >= 0; i--) {
            int k = m.marks()[i];
            out.replace(k, k + 1, "[" + name.charAt(k) + "]");
        }
        return out.toString();
    }

    /** The names in the order the query ranks them; those that do not match left out. */
    private static List<String> ranked(String query, String... names) {
        return List.of(names).stream()
                .filter(n -> match(query, n) != null)
                .sorted(
                        Comparator.comparingInt((String n) ->
                                        Objects.requireNonNull(match(query, n)).score())
                                .reversed())
                .toList();
    }

    @Test
    void aLetterOutsideTheBmpDoesNotStartAWordAfterIt() {
        assertThat(Fuzzy.wordStart("x\uD835\uDC00b", 3)).isFalse();
        assertThat(Fuzzy.wordStart("x\uD835\uDC00_b", 4)).isTrue();
    }

    @Test
    void theLettersInOrderNotNecessarilyTogether() {
        assertThat(match("BarAct", "BarcodeActivity")).isNotNull();
        assertThat(match("bact", "BarcodeActivity")).isNotNull();
        assertThat(match("tcab", "BarcodeActivity")).isNull();
        assertThat(match("BarcodeActivityX", "BarcodeActivity")).isNull();
        assertThat(match("", "BarcodeActivity")).isNull();
    }

    @Test
    void theStartsOfWordsAreMarked() {
        assertThat(marked("BA", "BarcodeActivity")).isEqualTo("[B]arcode[A]ctivity");
        assertThat(marked("bact", "BarcodeActivity")).isEqualTo("[B]arcode[A][c][t]ivity");
        assertThat(marked("barc", "BarcodeActivity")).isEqualTo("[B][a][r][c]odeActivity");
        assertThat(marked("srl", "setRunAfterLayout")).isEqualTo("[s]et[R]unAfter[L]ayout");
        assertThat(marked("id", "R$id")).isEqualTo("R$[i][d]");
    }

    @Test
    void prefixesWordsAndShortNamesComeFirst() {
        assertThat(ranked("act", "Activity", "BarcodeActivity", "Factory", "aCt"))
                .containsExactly("aCt", "Activity", "BarcodeActivity", "Factory");
        assertThat(ranked("BA", "BarcodeActivity", "Bad", "bA")).first().isEqualTo("bA");
        // The same letters, as the start of words or scattered.
        assertThat(ranked("ma", "MainActivity", "Image")).containsExactly("MainActivity", "Image");
    }

    @Test
    void aHumpMustFallOnTheStartOfAWord() {
        // The C of onCreate starts a word: not the c of Lifecycle.
        assertThat(match("onCreate", "RepeatOnLifecycleKt$repeatOnLifecycle$3$1$1")).isNull();
        assertThat(marked("onCreate", "onCreateView")).isEqualTo("[o][n][C][r][e][a][t][e]View");
        assertThat(match("getView", "getOverview")).isNull();
        assertThat(marked("getView", "getItemView")).isEqualTo("[g][e][t]Item[V][i][e][w]");
        // The first letter and a run of capitals are free: URL finds UrlHandler, BA Bad.
        assertThat(match("URL", "UrlHandler")).isNotNull();
        assertThat(match("BA", "Bad")).isNotNull();
        assertThat(match("Bar", "fooBar")).isNotNull();
        // Typed in small letters, nothing is asked of the name.
        assertThat(match("oncreate", "RepeatOnLifecycleKt$repeatOnLifecycle$3$1$1")).isNotNull();
    }

    @Test
    void theMaskTurnsDownNamesThatLackALetter() {
        var q = Fuzzy.query("xyz");
        assertThat(Fuzzy.mayMatch(q, Fuzzy.maskOf("BarcodeActivity"))).isFalse();
        assertThat(Fuzzy.mayMatch(q, Fuzzy.maskOf("Xyzzy"))).isTrue();
        assertThat(Fuzzy.mayMatch(Fuzzy.query("a$1"), Fuzzy.maskOf("A$1"))).isTrue();
    }
}
