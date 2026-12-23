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
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Usages of a method called through its interface or its parent class. */
class OverrideUsagesContractTest {

    private static final String PKG = "Lcom/forja/play/";
    private static JadxProject project;

    @BeforeAll
    static void open() throws URISyntaxException, InputException {
        List<Path> files = new ArrayList<>();
        for (String name : List.of("Player", "Base", "Loud", "Quiet", "Stage")) {
            var url = OverrideUsagesContractTest.class.getResource("/overrides/" + name + ".smali");
            files.add(Path.of(url.toURI()));
        }
        project = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
    }

    /** How many places in each class that has some, as {@code Stage 3}. */
    private static List<String> usages(String cls) {
        String id = PKG + cls + ";->play()V";
        List<String> out = new ArrayList<>();
        for (TreeNode c : project.usages(id).classes()) {
            int n = project.usagesIn(id, c.id()).places().size();
            if (n > 0) out.add(c.name() + " " + n);
        }
        return out;
    }

    @Test
    void callsThroughTheInterfaceAndTheParentAreUsages() {
        // Its own call, the interface's and the parent's; not super.play() in Loud and Quiet.
        assertThat(usages("Loud")).containsExactly("Stage 3");
        // No call names Quiet: only those that may run it.
        assertThat(usages("Quiet")).containsExactly("Stage 2");
    }

    @Test
    void aSuperCallIsAUsageOfTheMethodItNames() {
        assertThat(usages("Base")).containsExactly("Loud 1", "Quiet 1", "Stage 2");
    }

    @Test
    void callsToAnOverridingMethodAreNotUsagesOfTheParents() {
        assertThat(usages("Player")).containsExactly("Stage 1");
    }
}
