package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.CodeAnnotation;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** How {@code new Foo(…)} is matched to a constructor overload (S2-04). */
class UsagesTest {

    @Test
    void theArgumentsOfANewAreCounted() {
        assertThat(Usages.callArity("new Foo()", 7)).isZero();
        assertThat(Usages.callArity("new Foo( )", 7)).isZero();
        assertThat(Usages.callArity("new Foo(a, b(c, d), \"e,f\", ',', new int[]{1, 2})", 7))
                .isEqualTo(5);
        assertThat(Usages.callArity("new Foo<>(x)", 7)).isEqualTo(1);
        assertThat(Usages.callArity("new Foo<Map<A, B>>(x, y)", 7)).isEqualTo(2);
        assertThat(Usages.callArity("new Foo(/* a, b */)", 7)).isZero();
        assertThat(Usages.callArity("new Foo[3]", 7)).isEqualTo(Usages.NOT_A_CALL);
        assertThat(Usages.callArity("new Foo.Bar()", 7)).isEqualTo(Usages.NOT_A_CALL);
        assertThat(Usages.callArity("new Foo(", 7)).isEqualTo(Usages.UNKNOWN);
    }

    @Test
    void aNewOfAClassInsideOneNamedOutsideTheBmpIsFound() {
        String code = "new \uD835\uDC00.Foo()";
        var id = "Lcom/a/Foo;";
        var at = code.indexOf("Foo");
        var annotations = List.of(new CodeAnnotation(at, at + 3, "class", id, false));
        assertThat(Usages.places(code, annotations, id + "-><init>()V", 0, Set.of())).hasSize(1);
    }

    /** The odd names of the line shown around {@code name}, as their texts. */
    private static List<String> oddIn(String code, String name) {
        int at = code.indexOf(name);
        var place =
                Usages.place(
                        code,
                        Usages.lineStarts(code),
                        at,
                        at + name.length(),
                        CodeNames.lazily(code));
        return place.oddNames() == null
                ? null
                : place.oddNames().stream()
                        .map(r -> place.text().substring(r.start(), r.end()))
                        .toList();
    }

    @Test
    void theOddNamesOfALineAreThoseOutsideCommentsAndLiterals() {
        String odd = "Caf\u00e9";
        assertThat(oddIn("x(); " + odd + ".go(\"\u00e9\", '\u00e9'); // \u00e9", "go"))
                .containsExactly(odd);
        // Inside a block comment or a text block opened lines before.
        assertThat(oddIn("/*\n " + odd + " go\n*/", "go")).isNull();
        assertThat(oddIn("s = \"\"\"\n " + odd + " go\n\"\"\";", "go")).isNull();
        assertThat(oddIn("int go;", "go")).isNull();
    }

    @Test
    void aLineCutInsideAStringStillTellsItsNames() {
        // The line shown starts inside the string: lexed alone, its quote would open one.
        String code = "s(\"" + "\u00e9 ".repeat(200) + "\"); Caf\u00e9.go(\"\");";
        assertThat(oddIn(code, "go")).containsExactly("Caf\u00e9");
    }

    @Test
    void aMatchLongerThanTheLineShownKeepsItsOffsets() {
        String code = "  x = " + "a".repeat(1_000) + ";";
        var place = Usages.place(code, Usages.lineStarts(code), 6, 1_006, null);
        assertThat(place.start()).isEqualTo(6);
        assertThat(place.end()).isEqualTo(1_006);
        assertThat(place.text()).isEqualTo("a".repeat(Usages.MAX_TEXT));
        assertThat(place.from()).isZero();
        assertThat(place.to()).isEqualTo(Usages.MAX_TEXT);
    }
}
