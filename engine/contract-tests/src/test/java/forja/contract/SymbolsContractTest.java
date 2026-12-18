package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.protocol.NodeKind;
import forja.protocol.SymbolHit;
import forja.protocol.SymbolSearchResult;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** {@code symbols/search} (S2-05). */
class SymbolsContractTest {

    private static final String PKG = "Lcom/forja/fixtures/";
    private static JadxProject project;

    @BeforeAll
    static void open() {
        project = Fixtures.open();
    }

    @AfterAll
    static void close() {
        project.close();
    }

    private static SymbolSearchResult search(String query) {
        return project.searchSymbols(query, 50, () -> {});
    }

    private static List<String> ids(String query) {
        return search(query).hits().stream().map(SymbolHit::id).toList();
    }

    @Test
    void findsAClassByTheStartsOfItsWords() {
        SymbolHit first = search("Calc").hits().getFirst();
        assertThat(first.id()).isEqualTo(PKG + "Calc;");
        assertThat(first.kind()).isEqualTo(NodeKind.CLASS);
        assertThat(first.owner()).isEqualTo("com.forja.fixtures");
        assertThat(first.classId()).isEqualTo(PKG + "Calc;");
        assertThat(first.marks()).containsExactly(0, 1, 2, 3);
    }

    @Test
    void findsMethodsWithTheirParametersAndClass() {
        var adds = search("add").hits().stream().filter(h -> h.name().equals("add")).toList();
        assertThat(adds)
                .extracting(SymbolHit::detail)
                .containsExactlyInAnyOrder("(int, int)", "(double, double)", "(String, String)");
        assertThat(adds)
                .allSatisfy(h -> {
                    assertThat(h.kind()).isEqualTo(NodeKind.METHOD);
                    assertThat(h.owner()).isEqualTo("com.forja.fixtures.Calc");
                    assertThat(h.classId()).isEqualTo(PKG + "Calc;");
                });
        // Constructors are their class: not listed as methods.
        assertThat(ids("init")).noneMatch(id -> id.contains("<init>"));
    }

    @Test
    void classesComeBeforeMembers() {
        // Outer$Inner is a class; Holder has a field and a method called inner.
        List<SymbolHit> hits = search("inner").hits();
        assertThat(hits.getFirst().id()).isEqualTo(PKG + "Outer$Inner;");
        int lastClass = -1;
        int firstMember = hits.size();
        for (int i = 0; i < hits.size(); i++) {
            boolean member =
                    List.of(NodeKind.METHOD, NodeKind.FIELD, NodeKind.CONSTANT)
                            .contains(hits.get(i).kind());
            if (member) firstMember = Math.min(firstMember, i);
            else lastClass = i;
        }
        assertThat(lastClass).isLessThan(firstMember);
        assertThat(ids("inner")).contains(PKG + "Holder;->inner:" + PKG + "Outer$Inner;");
    }

    @Test
    void aRenamedNameIsFoundByBothNames() {
        // jadx renames a method called `do`, a Java keyword.
        SymbolHit renamed =
                search("do").hits().stream()
                        .filter(h -> "do".equals(h.original()))
                        .findFirst()
                        .orElseThrow();
        assertThat(renamed.name()).isNotEqualTo("do");
        assertThat(renamed.byOriginal()).isFalse(); // its new name holds "do" too
        SymbolHit byNew =
                search(renamed.name()).hits().stream()
                        .filter(h -> h.id().equals(renamed.id()))
                        .findFirst()
                        .orElseThrow();
        assertThat(byNew.byOriginal()).isFalse();
    }

    @Test
    void nothingMatchesNothing() {
        var r = search("zzqqxx");
        assertThat(r.hits()).isEmpty();
        assertThat(r.more()).isFalse();
    }

    @Test
    void theLimitIsKept() {
        var r = project.searchSymbols("e", 3, () -> {});
        assertThat(r.hits()).hasSize(3);
        assertThat(r.more()).isTrue();
    }
}
