package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * How {@link SmaliAnnotations} reads smali: which runs of text it takes for class descriptors and
 * looks up. With no project behind it (every lookup misses), what it asks for is what it found.
 */
class SmaliAnnotationsTest {

    private static List<String> lookedUp(String code) {
        List<String> asked = new ArrayList<>();
        var out =
                SmaliAnnotations.of(
                        code,
                        id -> {
                            asked.add(id);
                            return null;
                        });
        assertThat(out).isEmpty();
        return asked;
    }

    @Test
    void readsTheDescriptorsOfInstructionsAndSignatures() {
        String code =
                """
                .class public final La/B;
                .super Lc/D;
                .method public static run(IJLe/F;[[Lg/H;)Li/J;
                    invoke-virtual {p0, v1}, Lk/L;->m(ZLn/O;)V
                    iget-object v0, p0, Lp/Q;->r:[Ls/T;
                .end method
                """;
        assertThat(lookedUp(code))
                .containsExactly(
                        "La/B;", "Lc/D;", "Le/F;", "Lg/H;", "Li/J;", "Lk/L;", "Ln/O;", "Lp/Q;",
                        "Ls/T;");
    }

    @Test
    void stringsCommentsAndNumbersNameNoClass() {
        String code =
                """
                ###### Class a.B (a.B)
                # direct methods
                    const-string v0, "La/Quoted;" # La/Comment;
                    const-string v1, "escaped \\" La/StillQuoted;"
                    const-wide v2, 0x1FL
                    const/4 v3, 0xDL
                    .local v4, "x":Lu/V;
                """;
        assertThat(lookedUp(code)).containsExactly("Lu/V;");
    }

    @Test
    void aMemberNameIsNotTakenForAClass() {
        // `Lx;` here is part of the member's name, not a class: after ->, a name runs to ( or :.
        String code =
                """
                    invoke-static {}, La/B;->getLx()V
                    sget v0, La/B;->aLb:I
                .field public aLc:Lw/X;
                """;
        assertThat(lookedUp(code)).containsExactly("La/B;", "La/B;", "Lw/X;");
    }
}
