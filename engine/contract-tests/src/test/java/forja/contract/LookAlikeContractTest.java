package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.FilterNode;
import forja.protocol.Range;
import forja.protocol.SymbolHit;
import java.net.URISyntaxException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Names that look like others (S2-21): jadx keeps them, and Latin letters find them. */
class LookAlikeContractTest {

    private static final String LATIN = "Lcom/forja/look/MainActivity;";
    private static final String CYRILLIC = "Lcom/forja/look/Main\u0410ctivity;";
    private static JadxProject project;

    @BeforeAll
    static void open() throws URISyntaxException, InputException {
        List<Path> files = new ArrayList<>();
        for (String name : List.of("Latin", "Cyrillic")) {
            var url = LookAlikeContractTest.class.getResource("/lookalikes/" + name + ".smali");
            files.add(Path.of(url.toURI()));
        }
        project = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
    }

    @Test
    void theTreeFilterFindsBothWithTheirRanges() {
        var result = project.filter("mainactivity", 100, () -> {});
        assertThat(result.matches()).isEqualTo(2);
        var found = new ArrayList<FilterNode>();
        result.roots().forEach(root -> leaves(root, found));
        assertThat(found).extracting(n -> n.node().id()).containsExactlyInAnyOrder(LATIN, CYRILLIC);
        assertThat(found).extracting(FilterNode::match).containsOnly(new Range(0, 12));
        // With the full name too, and typing the Cyrillic letter finds only its class.
        assertThat(project.filter("look.MainAct", 100, () -> {}).matches()).isEqualTo(2);
        assertThat(project.filter("n\u0410c", 100, () -> {}).matches()).isEqualTo(1);
    }

    private static void leaves(FilterNode node, List<FilterNode> out) {
        if (node.match() != null) out.add(node);
        node.children().forEach(child -> leaves(child, out));
    }

    @Test
    void symbolsFindBothTheExactOneFirst() {
        var hits = project.searchSymbols("MainActivity", 50, () -> {}).hits();
        assertThat(hits).extracting(SymbolHit::id).containsExactly(LATIN, CYRILLIC);
        assertThat(hits.get(1).name()).isEqualTo("Main\u0410ctivity");
        assertThat(hits.get(1).marks()).isEqualTo(hits.get(0).marks());
        assertThat(project.searchSymbols("start", 50, () -> {}).hits())
                .extracting(SymbolHit::name)
                .containsExactly("st\u0430rt");
    }

    @Test
    void theIdsOpenTheRightClassWithItsRealName() {
        assertThat(project.classCode(CYRILLIC).code())
                .contains("class Main\u0410ctivity")
                .contains("void st\u0430rt()")
                .doesNotContain("class MainActivity");
        assertThat(project.classCode(LATIN).code()).contains("class MainActivity");
    }
}
