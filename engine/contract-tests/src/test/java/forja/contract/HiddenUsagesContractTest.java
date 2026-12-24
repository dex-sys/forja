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

/** Usages made by a class the tree does not have, as a lambda's: they are where it is written. */
class HiddenUsagesContractTest {

    private static final String PKG = "Lcom/forja/hidden/";
    private static JadxProject project;

    @BeforeAll
    static void open() throws URISyntaxException, InputException {
        List<Path> files = new ArrayList<>();
        for (String name : List.of("Worker", "Maker", "Maker$$ExternalSyntheticLambda0")) {
            var url = HiddenUsagesContractTest.class.getResource("/hidden/" + name + ".smali");
            files.add(Path.of(url.toURI()));
        }
        project = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
    }

    /** The classes to search, each with its places. */
    private static List<String> usages(String id) {
        List<String> out = new ArrayList<>();
        for (TreeNode c : project.usages(id).classes()) {
            out.add(c.name() + " " + project.usagesIn(id, c.id()).places().size());
        }
        return out;
    }

    @Test
    void theLambdaIsNotInTheTree() {
        assertThat(project.classCount()).isEqualTo(2);
    }

    @Test
    void aMethodALambdaCallsIsUsedWhereTheLambdaIsWritten() {
        assertThat(usages(PKG + "Worker;->work()V")).containsExactly("Maker 1", "Worker 0");
    }

    @Test
    void soAreAFieldAndAClass() {
        assertThat(usages(PKG + "Worker;->turns:I")).containsExactly("Maker 2", "Worker 0");
        assertThat(usages(PKG + "Worker;")).containsExactly("Maker 3", "Worker 0");
    }
}
