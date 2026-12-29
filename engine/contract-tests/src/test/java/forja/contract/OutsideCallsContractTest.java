package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.CallNode;
import forja.protocol.MethodCallsResult;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * Calls to a function that a class outside the APK declares, by the name of one of the APK that
 * inherits it (#194): the bytecode names the APK's, and the graph the one that declares it.
 */
class OutsideCallsContractTest {

    private static final String PKG = "Lcom/forja/outside/";
    private static final Runnable NEVER = () -> {};
    private static JadxProject project;

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        Path dir = Path.of(OutsideCallsContractTest.class.getResource("/outside").toURI());
        try (var files = Files.list(dir)) {
            project =
                    JadxProject.open(
                            files.sorted().toList(),
                            JadxProject.Options.defaults(),
                            OpenListener.NONE);
        }
    }

    @AfterAll
    static void close() {
        project.close();
        project = null;
    }

    /** What the function of Caller calls, as {@code Class.function}. */
    private static List<String> calledBy(String function, String type) {
        String id = PKG + "Caller;->" + function + "(" + type + ")V";
        MethodCallsResult r = project.methodCalls(List.of(id), id, false, 100, NEVER);
        return r.nodes().stream()
                .filter(n -> !n.id().equals(id))
                .map(n -> n.owner() + "." + n.name())
                .toList();
    }

    private static String own(String name) {
        return PKG + name + ";";
    }

    @Test
    void isOfTheInterfaceOutsideThatDeclaresIt() {
        assertThat(calledBy("job", own("Job"))).containsExactly("Runnable.run");
        assertThat(calledBy("night", own("NightJob"))).containsExactly("Runnable.run");
        assertThat(calledBy("half", own("HalfJob"))).containsExactly("Runnable.run");
        assertThat(calledBy("trust", own("Trust")))
                .containsExactly("X509TrustManager.checkServerTrusted");
    }

    @Test
    void isOfTheParentOutsideIfItHasIt() {
        assertThat(calledBy("title", own("JobScreen"))).containsExactly("Activity.finish");
        // Activity has no run(): it is the interface's.
        assertThat(calledBy("screen", own("JobScreen"))).containsExactly("Runnable.run");
        assertThat(calledBy("hash", own("Job"))).containsExactly("Object.hashCode");
    }

    @Test
    void isNeverOfObjectIfNobodyKnowsWhoDeclaresIt() {
        assertThat(calledBy("hook", own("Hooked"))).containsExactly("Hook.fire");
        assertThat(calledBy("lost", own("Lost"))).containsExactly("Lost.gone");
    }

    @Test
    void isAmongTheCallersOfTheOneThatDeclaresIt() {
        String run = "Ljava/lang/Runnable;->run()V";
        MethodCallsResult r = project.methodCalls(List.of(run), run, true, 100, NEVER);
        assertThat(r.nodes().stream().map(CallNode::name))
                .containsExactlyInAnyOrder("run", "job", "night", "half", "screen", "plain");
    }
}
