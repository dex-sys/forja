package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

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
    void aMatchLongerThanTheLineShownKeepsItsOffsets() {
        String code = "  x = " + "a".repeat(1_000) + ";";
        var place = Usages.place(code, Usages.lineStarts(code), 6, 1_006);
        assertThat(place.start()).isEqualTo(6);
        assertThat(place.end()).isEqualTo(1_006);
        assertThat(place.text()).isEqualTo("a".repeat(Usages.MAX_TEXT));
        assertThat(place.from()).isZero();
        assertThat(place.to()).isEqualTo(Usages.MAX_TEXT);
    }
}
