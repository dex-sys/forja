package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.JadxProject;
import forja.adapter.UnknownNodeException;
import forja.protocol.NodeKind;
import forja.protocol.TreeNode;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** {@code tree/children}: packages and classes by level. */
class TreeContractTest {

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
    void rootsCompactSinglePackageChainsAndGroupTheDefaultPackageLast() {
        assertThat(project.roots())
                .containsExactly(
                        new TreeNode("pkg:com.forja", NodeKind.PACKAGE, "com.forja", true, 8),
                        new TreeNode("pkg:", NodeKind.PACKAGE, "", true, 1));
        assertThat(project.children("pkg:"))
                .containsExactly(new TreeNode("LRoot;", NodeKind.CLASS, "Root", false));
    }

    @Test
    void packagesListSubpackagesThenClassesSortedByName() {
        assertThat(project.children("pkg:com.forja"))
                .extracting(TreeNode::id)
                .containsExactly("pkg:com.forja.fixtures", "pkg:com.forja.other");
        assertThat(project.children("pkg:com.forja.fixtures"))
                .extracting(TreeNode::name)
                .containsExactly("Animal", "Calc", "Config", "Dog", "Holder", "Lambdas", "Outer");
    }

    @Test
    void aCompactedPackageCanStillBeAskedForByItsOwnId() {
        assertThat(project.children("pkg:com"))
                .containsExactly(new TreeNode("pkg:com.forja", NodeKind.PACKAGE, "forja", true, 8));
    }

    @Test
    void innerClassesHangFromTheirClassButAnonymousOnesDoNot() {
        TreeNode outer = find(project.children("pkg:com.forja.fixtures"), "Outer");
        assertThat(outer.hasChildren()).isTrue();
        assertThat(project.children(outer.id()))
                .containsExactly(
                        new TreeNode(
                                "Lcom/forja/fixtures/Outer$Inner;",
                                NodeKind.CLASS,
                                "Inner",
                                false));
    }

    @Test
    void classKindsDriveTheIcons() {
        assertThat(project.children("pkg:com.forja.other"))
                .containsExactly(
                        new TreeNode(
                                "Lcom/forja/other/Shape;", NodeKind.INTERFACE, "Shape", false));
    }

    @Test
    void packagesCountTheTopLevelClassesBelowThem() {
        assertThat(project.children("pkg:com.forja"))
                .extracting(TreeNode::classes)
                .containsExactly(7, 1); // fixtures (Outer$Inner is not counted), other
        assertThat(project.children("pkg:com.forja.fixtures")).allMatch(n -> n.classes() == null);
    }

    @Test
    void hasChildrenTellsTheTruthEverywhere() {
        walk(project.roots());
        assertThat(project.classCount()).isEqualTo(9); // top-level classes
    }

    @Test
    void unknownIdsAreRejected() {
        assertThatThrownBy(() -> project.children("pkg:com.nope"))
                .isInstanceOf(UnknownNodeException.class)
                .hasMessage("Unknown node: pkg:com.nope");
        assertThatThrownBy(() -> project.children("Lcom/Nope;"))
                .isInstanceOf(UnknownNodeException.class);
    }

    private static void walk(List<TreeNode> nodes) {
        for (TreeNode n : nodes) {
            List<TreeNode> children = project.children(n.id());
            assertThat(children)
                    .as("children of %s", n.id())
                    .hasSize(n.hasChildren() ? children.size() : 0);
            if (n.hasChildren()) {
                assertThat(children).as("children of %s", n.id()).isNotEmpty();
                walk(children);
            }
        }
    }

    private static TreeNode find(List<TreeNode> nodes, String name) {
        return nodes.stream().filter(n -> n.name().equals(name)).findFirst().orElseThrow();
    }
}
