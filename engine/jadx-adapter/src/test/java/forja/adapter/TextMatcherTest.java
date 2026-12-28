package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.PatternSyntaxException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

class TextMatcherTest {

    private static final Runnable GO_ON = () -> {};

    private static TextMatcher literal(String query) {
        return TextMatcher.compile(query, false, false, false);
    }

    private static TextMatcher regex(String query) {
        return TextMatcher.compile(query, false, false, true);
    }

    /** What each match covers, as {@code start:text}. */
    private static List<String> found(TextMatcher matcher, String text) {
        return matcher.find(text, 100, GO_ON).ranges().stream()
                .map(r -> r[0] + ":" + text.substring(r[0], r[1]))
                .toList();
    }

    @Test
    void aTextIgnoresCaseUnlessAsked() {
        assertThat(found(literal("key"), "Key KEY key")).containsExactly("0:Key", "4:KEY", "8:key");
        assertThat(found(TextMatcher.compile("key", true, false, false), "Key KEY key"))
                .containsExactly("8:key");
    }

    @Test
    void aTextIsNotAnExpression() {
        assertThat(found(literal("a.b("), "a.b( axb(")).containsExactly("0:a.b(");
        assertThat(found(TextMatcher.compile("a.b(", true, false, false), "a.b( axb("))
                .containsExactly("0:a.b(");
    }

    @Test
    void caseIsIgnoredBeyondAscii() {
        assertThat(found(literal("año ñ"), "AÑO Ñ")).containsExactly("0:AÑO Ñ");
        assertThat(found(regex("σ+"), "ΣΣ")).containsExactly("0:ΣΣ");
        assertThat(found(TextMatcher.compile("ñ", true, false, false), "Ñ")).isEmpty();
    }

    @Test
    void wholeWordsDoNotTouchLettersDigitsOrUnderscores() {
        var whole = TextMatcher.compile("key", false, true, false);
        assertThat(found(whole, "key monkey keys key_ 2key (key) key"))
                .containsExactly("0:key", "27:key", "32:key");
        // `$` is not part of a word, and a letter beyond ASCII is.
        assertThat(found(whole, "$key$ ñkey keyé")).containsExactly("1:key");
        // An edge that is not a word character may touch anything.
        assertThat(found(TextMatcher.compile("(key)", false, true, false), "a(key)b"))
                .containsExactly("1:(key)");
        assertThat(found(TextMatcher.compile("$x", true, true, false), "a$x $xy"))
                .containsExactly("1:$x");
    }

    @Test
    void aMatchThatSplitsAWordDoesNotHideTheNext() {
        for (boolean matchCase : new boolean[] {true, false}) {
            var whole = TextMatcher.compile("a.a", matchCase, true, false);
            assertThat(found(whole, "xa.a.a")).containsExactly("3:a.a");
        }
    }

    @Test
    void anExpressionWithItsOptions() {
        assertThat(found(regex("k[a-z]y"), "Key kay")).containsExactly("0:Key", "4:kay");
        assertThat(found(TextMatcher.compile("k[a-z]y", true, false, true), "Key kay"))
                .containsExactly("4:kay");
        assertThat(found(TextMatcher.compile("k\\w+", false, true, true), "ok key_1 keys"))
                .containsExactly("3:key_1", "9:keys");
        assertThat(found(TextMatcher.compile("k..", true, true, true), "keys key"))
                .containsExactly("5:key");
    }

    private static TextMatcher wholeRegex(String query) {
        return TextMatcher.compile(query, true, true, true);
    }

    @Test
    void aWholeWordExpressionTriesItsOtherWaysToMatch() {
        assertThat(found(wholeRegex("get|getName"), "a.getName() get()"))
                .containsExactly("2:getName", "12:get");
        assertThat(found(wholeRegex("a\\w*?"), "abc a")).containsExactly("0:abc", "4:a");
    }

    @Test
    void wordEdgesKeepTheExpressionAsTyped() {
        assertThat(found(wholeRegex("(?i)KEY"), "monkey Key")).containsExactly("7:Key");
        assertThat(found(wholeRegex("(a)b\\1"), "xaba aba")).containsExactly("5:aba");
        assertThat(found(wholeRegex("(?x) k e y # a comment"), "keys key"))
                .containsExactly("5:key");
        assertThat(found(wholeRegex("\\Qa.b"), "xa.b a.b")).containsExactly("5:a.b");
        // At the ends of a line, with what looks behind and ahead.
        assertThat(found(wholeRegex("(?<!x)key"), "key\nkey")).containsExactly("0:key", "4:key");
        // An edge that is not a word character may touch anything.
        assertThat(found(wholeRegex("\\(key\\)"), "a(key)b")).containsExactly("1:(key)");
        assertThatThrownBy(() -> wholeRegex("a)(b"))
                .isInstanceOf(PatternSyntaxException.class)
                .hasMessageStartingWith("Unmatched closing ')'")
                .hasMessageNotContaining("?:");
    }

    @Test
    void anchorsAreTheEndsOfALine() {
        String text = "int a;\r\nint b;\nx";
        assertThat(found(regex("^int"), text)).containsExactly("0:int", "8:int");
        assertThat(found(regex(";$"), text)).containsExactly("5:;", "13:;");
    }

    @Test
    void aMatchNeverCrossesALine() {
        assertThat(found(regex("a\\s+b"), "a\nb a b")).containsExactly("4:a b");
        assertThat(found(regex("a[^x]*b"), "a1\n2b")).isEmpty();
        assertThat(found(regex("(?s)a.b"), "a\nb")).isEmpty();
    }

    @Test
    void emptyMatchesAreSkipped() {
        assertThat(found(regex("x*"), "ab\n\nxx")).containsExactly("4:xx");
        assertThat(found(regex("^"), "ab\ncd")).isEmpty();
        assertThat(literal("a").first("", GO_ON)).isNull();
    }

    @Test
    void placesAreCappedAndCountingStops() {
        var m = literal("a").find("a".repeat(20_000), 100, GO_ON);
        assertThat(m.ranges()).hasSize(100);
        assertThat(m.count()).isEqualTo(TextMatcher.MAX_COUNT);
    }

    @Test
    void aBadExpressionSaysWhy() {
        assertThatThrownBy(() -> regex("(a"))
                .isInstanceOf(PatternSyntaxException.class)
                .hasMessageStartingWith("Unclosed group near index 2");
        // Without the regex option it is just a text.
        assertThat(found(literal("(a"), "(a")).containsExactly("0:(a");
    }

    @Test
    @Timeout(20)
    void anExpressionThatBacktracksForEverIsStopped() {
        var slow =
                TextMatcher.compile(
                        "(.*a){25}$", true, false, true, TimeUnit.MILLISECONDS.toNanos(100));
        String text = "a".repeat(5_000) + "b";
        assertThatThrownBy(() -> slow.find(text, 100, GO_ON))
                .isInstanceOf(TextMatcher.TooSlowException.class);
    }

    @Test
    @Timeout(20)
    void theClassicNestedRepetitionEnds() {
        var nested =
                TextMatcher.compile(
                        "(a+)+$", true, false, true, TimeUnit.MILLISECONDS.toNanos(100));
        String text = "a".repeat(100_000) + "b";
        try {
            assertThat(nested.find(text, 100, GO_ON).count()).isZero();
        } catch (TextMatcher.TooSlowException e) {
            // Stopped by the time or by the depth of the recursion: either is fine.
        }
    }

    @Test
    void aRepetitionThatRecursesTooDeepCountsAsTooSlow() {
        var deep = TextMatcher.compile("(a|b)*c", true, false, true);
        assertThatThrownBy(() -> deep.find("ab".repeat(1_000_000), 100, GO_ON))
                .isInstanceOf(TextMatcher.TooSlowException.class);
    }

    @Test
    @Timeout(20)
    void aCancelledSearchStopsInTheMiddleOfAnExpression() {
        var slow = regex("(.*a){25}$");
        var checks = new AtomicInteger();
        Runnable cancel =
                () -> {
                    if (checks.incrementAndGet() > 3) throw new CancellationException();
                };
        assertThatThrownBy(() -> slow.find("a".repeat(5_000) + "b", 100, cancel))
                .isInstanceOf(CancellationException.class);
    }

    /** The rows of a table (S3-14) are one item: they share its time and its limit. */
    @Test
    void theRowsOfATableAreFoundOnceEach() {
        var rows = List.of("a key", "nothing", "key of a key", "");
        var matcher = TextMatcher.compile("KEY", false, false, false);
        var found = matcher.rows(rows.size(), rows::get, 1, matcher.deadline(), () -> {});
        assertThat(found.count()).isEqualTo(2);
        assertThat(found.rows()).containsExactly(0);
        assertThat(found.ranges()).containsExactly(new int[] {2, 5});
        assertThat(matcher.rows(20_000, i -> "key", 100, matcher.deadline(), () -> {}).count())
                .isEqualTo(TextMatcher.MAX_COUNT);
    }

    @Test
    void theRowsOfATableShareTheTimeOfAnItem() {
        // Each row is quick: it is all of them that are not.
        var matcher =
                TextMatcher.compile("(a+)+b", true, false, true, TimeUnit.MILLISECONDS.toNanos(50));
        // What was found before the time ended is not lost.
        var found =
                matcher.rows(
                        200_000,
                        i -> i == 0 ? "aab" : "a".repeat(18),
                        1,
                        matcher.deadline(),
                        () -> {});
        assertThat(found.partial()).isTrue();
        assertThat(found.rows()).containsExactly(0);
        // Another table after it has no time of its own.
        var after = matcher.rows(10, i -> "aab", 1, System.nanoTime() - 1, () -> {});
        assertThat(after.partial()).isTrue();
        assertThat(after.count()).isZero();
    }
}
