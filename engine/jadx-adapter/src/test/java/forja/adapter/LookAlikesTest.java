package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The table of look-alikes (S2-21), checked against the Unicode names of its characters. */
class LookAlikesTest {

    private static final Map<String, Character> TABLE = new LinkedHashMap<>();

    private static void pairs(String prefix, Object... nameAndLetter) {
        for (int i = 0; i < nameAndLetter.length; i += 2) {
            TABLE.put(prefix + nameAndLetter[i], (Character) nameAndLetter[i + 1]);
        }
    }

    static {
        pairs(
                "CYRILLIC CAPITAL LETTER ",
                "A",
                'A',
                "VE",
                'B',
                "ES",
                'C',
                "IE",
                'E',
                "EN",
                'H',
                "BYELORUSSIAN-UKRAINIAN I",
                'I',
                "JE",
                'J',
                "KA",
                'K',
                "EM",
                'M',
                "O",
                'O',
                "ER",
                'P',
                "QA",
                'Q',
                "DZE",
                'S',
                "TE",
                'T',
                "WE",
                'W',
                "HA",
                'X',
                "U",
                'Y',
                "STRAIGHT U",
                'Y');
        pairs(
                "CYRILLIC SMALL LETTER ",
                "A",
                'a',
                "ES",
                'c',
                "KOMI DE",
                'd',
                "IE",
                'e',
                "SHHA",
                'h',
                "BYELORUSSIAN-UKRAINIAN I",
                'i',
                "JE",
                'j',
                "O",
                'o',
                "ER",
                'p',
                "QA",
                'q',
                "DZE",
                's',
                "WE",
                'w',
                "HA",
                'x',
                "U",
                'y');
        pairs(
                "GREEK CAPITAL ",
                "LETTER ALPHA",
                'A',
                "LETTER BETA",
                'B',
                "LUNATE SIGMA SYMBOL",
                'C',
                "LETTER EPSILON",
                'E',
                "LETTER ETA",
                'H',
                "LETTER IOTA",
                'I',
                "LETTER KAPPA",
                'K',
                "LETTER MU",
                'M',
                "LETTER NU",
                'N',
                "LETTER OMICRON",
                'O',
                "LETTER RHO",
                'P',
                "LETTER TAU",
                'T',
                "LETTER CHI",
                'X',
                "LETTER UPSILON",
                'Y',
                "LETTER ZETA",
                'Z');
        pairs("GREEK ", "LUNATE SIGMA SYMBOL", 'c', "LETTER YOT", 'j');
        pairs("GREEK SMALL LETTER ", "OMICRON", 'o', "NU", 'v');
    }

    @Test
    void theTableIsExactlyThesePairs() {
        var expected = new LinkedHashMap<Integer, Character>();
        TABLE.forEach((name, letter) -> expected.put(Character.codePointOf(name), letter));
        for (char c = 'A'; c <= 'Z'; c++) {
            expected.put(Character.codePointOf("FULLWIDTH LATIN CAPITAL LETTER " + c), c);
            char small = Character.toLowerCase(c);
            expected.put(Character.codePointOf("FULLWIDTH LATIN SMALL LETTER " + c), small);
        }
        var actual = new LinkedHashMap<Integer, Character>();
        for (int i = 0; i <= 0xFFFF; i++) {
            if (LookAlikes.fold((char) i) != i) actual.put(i, LookAlikes.fold((char) i));
        }
        assertThat(actual).containsExactlyInAnyOrderEntriesOf(expected);
    }

    @Test
    void eachCaseKeepsItsCase() {
        for (int i = 0; i <= 0xFFFF; i++) {
            char folded = LookAlikes.fold((char) i);
            if (folded == i) continue;
            assertThat(Character.isUpperCase(folded))
                    .as(Character.getName(i))
                    .isEqualTo(Character.isUpperCase(i));
        }
    }

    @Test
    void foldsTextKeepingItsLength() {
        assertThat(LookAlikes.fold("Main\u0410ctivity")).isEqualTo("MainActivity");
        String ascii = "MainActivity";
        assertThat(LookAlikes.fold(ascii)).isSameAs(ascii);
        // Small ve does not look like b; accents are not look-alikes.
        assertThat(LookAlikes.fold("\u0432\u00e9")).isEqualTo("\u0432\u00e9");
    }
}
