package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.TreeNode;
import java.net.URISyntaxException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Private members used from another class through a function of the compiler (#193). */
class AccessorUsagesContractTest {

    private static final String PKG = "Lcom/forja/accessor/";
    private static final String FIELD = PKG + "Safe;->code:I";
    private static final String METHOD = PKG + "Safe;->open(I)I";
    private JadxProject project;

    @BeforeEach
    void open() throws URISyntaxException, InputException {
        List<Path> files = new ArrayList<>();
        for (String name : List.of("Safe", "Thief", "Heir", "Shop", "Till", "Clerk", "Night")) {
            var url = getClass().getResource("/accessor/" + name + ".smali");
            files.add(Path.of(url.toURI()));
        }
        project = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterEach
    void close() {
        project.close();
    }

    /** The classes to search, each with its places. */
    private List<String> usages(String id) {
        List<String> out = new ArrayList<>();
        for (TreeNode c : project.usages(id).classes()) {
            out.add(c.name() + " " + project.usagesIn(id, c.id()).places().size());
        }
        return out;
    }

    private List<String> classes(String id) {
        return project.usages(id).classes().stream().map(TreeNode::name).toList();
    }

    @Test
    void areFoundBeforeAnyClassIsDecompiledAndAfter() {
        assertThat(classes(FIELD)).containsExactly("Safe", "Thief");
        assertThat(classes(METHOD)).containsExactly("Safe", "Thief");
        for (int i = 0; i < 2; i++) {
            assertThat(usages(FIELD)).containsExactly("Safe 1", "Thief 1");
            assertThat(usages(METHOD)).containsExactly("Safe 0", "Thief 1");
        }
    }

    @Test
    void theClassesWhoseBytecodeUsesItAreSaid() {
        assertThat(project.usages(FIELD).used()).containsExactly(PKG + "Safe;");
        // Only its accessor calls it, and jadx writes that in Thief, whose smali does not name it.
        assertThat(project.usages(METHOD).used()).isEmpty();
        // super() is not written: nothing but this says that Heir calls it.
        String constructor = PKG + "Safe;-><init>()V";
        assertThat(usages(constructor)).containsExactly("Heir 0", "Safe 0");
        assertThat(project.usages(constructor).used()).containsExactly(PKG + "Heir;");
        // A class is not said to use itself.
        assertThat(project.usages(PKG + "Safe;").used()).doesNotContain(PKG + "Safe;");
    }

    @Test
    void theValueAFieldStartsWithIsNotAUse() {
        String total = PKG + "Till;->total:I";
        assertThat(usages(total)).containsExactly("Till 0");
        assertThat(project.usages(total).used()).isEmpty();
    }

    @Test
    void whoCallsItWithDefaultArgumentsDoesNotNameIt() {
        String pay = PKG + "Till;->pay(I)V";
        assertThat(classes(pay)).contains("Clerk");
        assertThat(project.usages(pay).used()).doesNotContain(PKG + "Clerk;");
    }

    @Test
    void aCallThroughTheParentUsesItButOneToSuperDoesNot() {
        String open = PKG + "Till;->open()V";
        assertThat(usages(open)).contains("Clerk 1", "Night 0");
        assertThat(project.usages(open).used()).containsExactly(PKG + "Clerk;");
    }
}
