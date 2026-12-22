package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Which names are kept as the APK has them (S2-21), by group of character. */
class OddNamesPassTest {

    @ParameterizedTest
    @ValueSource(
            strings = {
                "MainActivity",
                "a$b_1",
                "Main\u0410ctivity", // Cyrillic
                "\u0391lpha", // Greek
                "caf\u00e9", // precomposed accent
                "\u4e2d\u6587", // CJK
                "x\u0966", // Devanagari digit
                "x\uff11", // fullwidth digit
                "\ud835\udc00" // outside the BMP: mathematical bold A
            })
    void keepsLettersAndDigitsReadLeftToRight(String name) {
        assertThat(OddNamesPass.keeps(name)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "a\u0007", // ASCII control, as jadx renames it
                "a\u0085", // C1 control
                "a\u00ad", // format: soft hyphen
                "a\u200b", // zero width space
                "a\u200d", // zero width joiner
                "a\u202e", // bidi override
                "a\u2066", // bidi isolate
                "e\u0301", // combining mark, Mn
                "\u0915\u0903", // Mc
                "a\u20dd", // Me
                "\u05d0", // Hebrew
                "\u0627", // Arabic
                "\u06e5\u06e1", // Arabic marks, as obfuscators use them
                "\u0661", // Arabic-Indic digit
                "a\u0378", // unassigned
                "a\ue000", // private use
                "a\u3164", // hangul filler
                "a\uffa0",
                "a\u115f",
                "a\u1160",
                "a\u00a0", // not a letter
                "a\u00d7",
                "a\ud800" // a lone surrogate
            })
    void renamesTheRest(String name) {
        assertThat(OddNamesPass.keeps(name)).isFalse();
    }
}
