package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Where a name jadx points at ends. */
class AnnotationsTest {

    /** U+1D400, a letter outside the BMP: two chars, neither of them a letter. */
    private static final String BOLD_A = "\uD835\uDC00";

    @Test
    void namesOutsideTheBmpAreReadWhole() {
        assertThat(Annotations.identEnd("new Math" + BOLD_A + "b();", 4)).isEqualTo(11);
        assertThat(Annotations.identEnd(BOLD_A + BOLD_A + ".go()", 0)).isEqualTo(4);
        assertThat(Annotations.identEnd("a b", 1)).isEqualTo(1);
    }
}
