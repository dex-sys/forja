package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.FilterNode;
import forja.protocol.NodeKind;
import forja.protocol.Range;
import forja.protocol.TreeFilterResult;
import forja.protocol.TreeNode;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** {@code tree/filter}: the tree pruned to the classes whose name matches. */
class FilterContractTest {

    private static final Runnable NEVER = () -> {};

    private static JadxProject project;

    @BeforeAll
    static void open() {
        project = Fixtures.open();
    }

    @AfterAll
    static void close() {
        project.close();
    }

    @Test
    void keepsTheMatchesAndThePathToThemWithTheTreesOwnNodes() {
        TreeFilterResult r = project.filter("dog", 100, NEVER);

        assertThat(r.matches()).isEqualTo(1);
        assertThat(r.truncated()).isFalse();
        FilterNode com = single(r.roots());
        assertThat(com.node()).isEqualTo(project.roots().get(0)); // compacted as in the tree
        assertThat(com.match()).isNull();
        FilterNode fixtures = single(com.children());
        assertThat(fixtures.node().id()).isEqualTo("pkg:com.forja.fixtures");
        FilterNode dog = single(fixtures.children());
        assertThat(dog.node())
                .isEqualTo(new TreeNode("Lcom/forja/fixtures/Dog;", NodeKind.CLASS, "Dog", false));
        assertThat(dog.match()).isEqualTo(new Range(0, 3));
        assertThat(dog.children()).isEmpty();
    }

    @Test
    void aDottedQueryMatchesThePackageAsTheTreeShowsIt() throws Exception {
        // jadx renames the package `a.do` (a keyword); the tree shows the raw name, so must the
        // filter: what the user reads is what they type.
        Path thing = Path.of(getClass().getResource("/renamed/a/do/Thing.smali").toURI());
        try (JadxProject renamed =
                JadxProject.open(
                        List.of(thing), JadxProject.Options.defaults(), OpenListener.NONE)) {
            assertThat(renamed.roots()).extracting(TreeNode::name).containsExactly("a.do");
            FilterNode match = only(renamed.filter("do.thing", 100, NEVER));
            assertThat(match.node().name()).isEqualTo("Thing");
            assertThat(match.match()).isEqualTo(new Range(0, 5));
            assertThat(renamed.filter("a.do.Th", 100, NEVER).matches()).isEqualTo(1);
        }
    }

    @Test
    void ignoresCaseAndMarksWhereTheNameMatches() {
        FilterNode calc = only(project.filter("ALC", 100, NEVER));
        assertThat(calc.node().name()).isEqualTo("Calc");
        assertThat(calc.match()).isEqualTo(new Range(1, 4));
    }

    @Test
    void anInnerClassBringsItsOuterClassAlongUnmarked() {
        TreeFilterResult r = project.filter("inner", 100, NEVER);
        FilterNode outer = single(single(single(r.roots()).children()).children());
        assertThat(outer.node().name()).isEqualTo("Outer");
        assertThat(outer.match()).isNull();
        assertThat(single(outer.children()).node().name()).isEqualTo("Inner");
        assertThat(single(outer.children()).match()).isEqualTo(new Range(0, 5));
    }

    @Test
    void theDefaultPackageStaysLast() {
        TreeFilterResult r = project.filter("o", 100, NEVER);
        assertThat(r.roots())
                .extracting(n -> n.node().id())
                .containsExactly("pkg:com.forja", "pkg:");
        assertThat(single(r.roots().get(1).children()).node().name()).isEqualTo("Root");
    }

    @Test
    void aQueryWithADotMatchesTheQualifiedName() {
        // Only the package part matches: the class is kept, with an empty mark.
        FilterNode shape = only(project.filter("forja.other", 100, NEVER));
        assertThat(shape.node().name()).isEqualTo("Shape");
        assertThat(shape.match()).isEqualTo(new Range(0, 0));

        assertThat(only(project.filter("other.sh", 100, NEVER)).match()).isEqualTo(new Range(0, 2));
        // '$' counts as a dot, so the binary name of an inner class finds it too.
        assertThat(project.filter("outer$in", 100, NEVER).matches()).isEqualTo(1);
        assertThat(project.filter("Outer.Inner", 100, NEVER).matches()).isEqualTo(1);
    }

    @Test
    void countsEveryMatchButKeepsOnlyTheFirstOnesInTreeOrder() {
        // Animal, Calc, Lambdas and Shape contain an "a".
        TreeFilterResult r = project.filter("a", 2, NEVER);
        assertThat(r.matches()).isEqualTo(4);
        assertThat(r.truncated()).isTrue();
        assertThat(marked(r.roots())).containsExactly("Animal", "Calc");
        // A package left without kept matches is pruned.
        assertThat(single(r.roots()).children())
                .extracting(n -> n.node().name())
                .containsExactly("fixtures");
    }

    @Test
    void noMatchMeansAnEmptyTree() {
        TreeFilterResult r = project.filter("zzz", 100, NEVER);
        assertThat(r.roots()).isEmpty();
        assertThat(r.matches()).isZero();
        assertThat(r.truncated()).isFalse();
    }

    @Test
    void everyKeptNodeIsWhatTreeChildrenGivesAtThatPlace() {
        TreeFilterResult r = project.filter("e", 100, NEVER);
        assertThat(project.roots()).containsAll(r.roots().stream().map(FilterNode::node).toList());
        checkAgainstTree(r.roots());
    }

    @Test
    void canBeCancelled() {
        assertThatThrownBy(() ->
                        project.filter(
                                "a",
                                100,
                                () -> {
                                    throw new CancellationException();
                                }))
                .isInstanceOf(CancellationException.class);
    }

    private static void checkAgainstTree(List<FilterNode> nodes) {
        for (FilterNode n : nodes) {
            if (n.children().isEmpty()) continue;
            assertThat(project.children(n.node().id()))
                    .as("children of %s", n.node().id())
                    .containsAll(n.children().stream().map(FilterNode::node).toList());
            checkAgainstTree(n.children());
        }
    }

    private static List<String> marked(List<FilterNode> nodes) {
        var out = new ArrayList<String>();
        for (FilterNode n : nodes) {
            if (n.match() != null) out.add(n.node().name());
            out.addAll(marked(n.children()));
        }
        return out;
    }

    /** The only match of a result, wherever it is. */
    private static FilterNode only(TreeFilterResult r) {
        assertThat(r.matches()).isEqualTo(1);
        FilterNode n = single(r.roots());
        while (n.match() == null) n = single(n.children());
        return n;
    }

    private static FilterNode single(List<FilterNode> nodes) {
        assertThat(nodes).hasSize(1);
        return nodes.get(0);
    }
}
