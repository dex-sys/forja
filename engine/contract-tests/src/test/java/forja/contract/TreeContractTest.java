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
                .containsExactly(new TreeNode("LRoot;", NodeKind.CLASS, "Root", true));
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
                .filteredOn(n -> !n.id().contains("->"))
                .containsExactly(
                        new TreeNode(
                                "Lcom/forja/fixtures/Outer$Inner;", NodeKind.CLASS, "Inner", true));
    }

    @Test
    void aClassHoldsItsInnerClassesThenFieldsThenMethodsInTheOrderOfTheCode() {
        // twice is at line 20 and task at line 30: the dex has them the other way round.
        assertThat(project.children("Lcom/forja/fixtures/Outer;"))
                .extracting(TreeNode::name)
                .containsExactly("Inner", "Outer", "twice", "task");
        assertThat(project.children("Lcom/forja/fixtures/Outer;"))
                .filteredOn(n -> n.name().equals("twice"))
                .containsExactly(
                        new TreeNode(
                                "Lcom/forja/fixtures/Outer;->twice(I)I",
                                NodeKind.METHOD,
                                "twice",
                                false,
                                null,
                                "(int)",
                                "int",
                                null));
    }

    @Test
    void membersCarryTheirKindTypeAndWhetherTheCompilerMadeThem() {
        String level = "Lcom/forja/fixtures/Config$Level;";
        assertThat(project.children(level))
                .containsExactly(
                        member(
                                level + "->$VALUES:[" + level,
                                NodeKind.CONSTANT,
                                "$VALUES",
                                null,
                                "Config.Level[]",
                                true),
                        member(
                                level + "->HIGH:" + level,
                                NodeKind.CONSTANT,
                                "HIGH",
                                null,
                                "Config.Level",
                                false),
                        member(
                                level + "->LOW:" + level,
                                NodeKind.CONSTANT,
                                "LOW",
                                null,
                                "Config.Level",
                                false),
                        member(level + "->weight:I", NodeKind.FIELD, "weight", null, "int", false),
                        member(
                                level + "->$values()[" + level,
                                NodeKind.METHOD,
                                "$values",
                                "()",
                                "Config.Level[]",
                                true),
                        member(
                                level + "-><clinit>()V",
                                NodeKind.METHOD,
                                "<clinit>",
                                null,
                                null,
                                false),
                        member(
                                level + "-><init>(Ljava/lang/String;II)V",
                                NodeKind.METHOD,
                                "Level",
                                "(String, int, int)",
                                null,
                                false),
                        member(
                                level + "->valueOf(Ljava/lang/String;)" + level,
                                NodeKind.METHOD,
                                "valueOf",
                                "(String)",
                                "Config.Level",
                                false),
                        member(
                                level + "->values()[" + level,
                                NodeKind.METHOD,
                                "values",
                                "()",
                                "Config.Level[]",
                                false),
                        member(
                                level + "->weight()I",
                                NodeKind.METHOD,
                                "weight",
                                "()",
                                "int",
                                false));
        assertThat(project.children("Lcom/forja/fixtures/Lambdas;"))
                .filteredOn(n -> Boolean.TRUE.equals(n.synthetic()))
                .extracting(TreeNode::name)
                .containsExactly("lambda$greeter$0");
    }

    @Test
    void decompilingAClassDoesNotChangeItsMembers() {
        // jadx's passes change a class's methods and flags as they decompile it: the tree keeps
        // the members as they were after loading. A project of its own, nothing decompiled yet.
        try (JadxProject fresh = Fixtures.open()) {
            var ids = new java.util.ArrayList<String>();
            collectClasses(fresh, fresh.roots(), ids);
            var before = new java.util.LinkedHashMap<String, List<TreeNode>>();
            for (String id : ids) before.put(id, fresh.children(id));
            for (String id : ids) fresh.classCode(id);
            for (String id : ids) {
                assertThat(fresh.children(id)).as("children of %s", id).isEqualTo(before.get(id));
            }
        }
    }

    private static void collectClasses(JadxProject p, List<TreeNode> nodes, List<String> out) {
        for (TreeNode n : nodes) {
            if (n.id().contains("->")) continue;
            if (!n.kind().equals(NodeKind.PACKAGE)) out.add(n.id());
            if (n.hasChildren()) collectClasses(p, p.children(n.id()), out);
        }
    }

    @Test
    void aMemberHasNoChildrenAndAnUnknownClassIsStillRejected() {
        assertThat(project.children("Lcom/forja/fixtures/Outer;->task()Ljava/lang/Runnable;"))
                .isEmpty();
        assertThatThrownBy(() -> project.children("Lcom/Nope;->x()V"))
                .isInstanceOf(UnknownNodeException.class);
    }

    private static TreeNode member(
            String id, String kind, String name, String params, String type, boolean synthetic) {
        return new TreeNode(id, kind, name, false, null, params, type, synthetic ? true : null);
    }

    @Test
    void classKindsDriveTheIcons() {
        assertThat(project.children("pkg:com.forja.other"))
                .containsExactly(
                        new TreeNode("Lcom/forja/other/Shape;", NodeKind.INTERFACE, "Shape", true));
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
