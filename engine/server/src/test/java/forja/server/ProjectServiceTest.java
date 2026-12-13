package forja.server;

import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.google.gson.GsonBuilder;
import forja.protocol.ClassCodeParams;
import forja.protocol.ClientInfo;
import forja.protocol.CodeAnnotation;
import forja.protocol.ErrorCodes;
import forja.protocol.InitializeParams;
import forja.protocol.NodeKind;
import forja.protocol.OpenPhase;
import forja.protocol.OpenProjectParams;
import forja.protocol.ProgressParams;
import forja.protocol.ProtocolVersion;
import forja.protocol.TreeChildrenParams;
import forja.protocol.TreeNode;
import forja.protocol.WorkDoneProgress;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import org.eclipse.lsp4j.jsonrpc.ResponseErrorException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** project/open, tree/children and class/code over JSON-RPC. */
class ProjectServiceTest {

    private static final String HELLO = "Lcom/forja/hello/Hello;";

    @TempDir Path tmp;
    private EngineHarness h;

    @BeforeEach
    void start() throws Exception {
        h = new EngineHarness();
        h.engine
                .initialize(
                        new InitializeParams(
                                ProtocolVersion.CURRENT.toString(), new ClientInfo("test", "0")))
                .get(5, SECONDS);
    }

    @AfterEach
    void stop() throws Exception {
        h.close();
    }

    static Path hello() {
        try {
            return Path.of(ProjectServiceTest.class.getResource("/fixtures/Hello.smali").toURI());
        } catch (URISyntaxException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void opensAFileAndReportsItsPhases() throws Exception {
        var result =
                h.engine.open(new OpenProjectParams(hello().toString(), "open-1")).get(30, SECONDS);

        var summary = result.project();
        assertThat(summary.name()).isEqualTo("Hello.smali");
        assertThat(summary.sizeBytes()).isEqualTo(Files.size(hello()));
        assertThat(summary.sha256()).isEqualTo(sha256(hello()));
        assertThat(summary.classCount()).isEqualTo(1);
        assertThat(summary.jadxVersion()).isEqualTo("1.5.6");
        assertThat(result.roots())
                .containsExactly(
                        new TreeNode(
                                "pkg:com.forja.hello", NodeKind.PACKAGE, "com.forja.hello", true));

        List<ProgressParams> events = drainUntilEnd();
        assertThat(events)
                .extracting(p -> p.value().kind() + ":" + p.value().message())
                .containsExactly(
                        "begin:null",
                        "report:" + OpenPhase.READING,
                        "report:" + OpenPhase.LOADING,
                        "report:" + OpenPhase.INDEXING,
                        "end:done");
        assertThat(events.getFirst().value().title()).isEqualTo("Open Hello.smali");
    }

    @Test
    void servesTheTreeAndTheCode() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        assertThat(h.engine.children(new TreeChildrenParams(null)).get(5, SECONDS).children())
                .extracting(TreeNode::id)
                .containsExactly("pkg:com.forja.hello");
        assertThat(
                        h.engine
                                .children(new TreeChildrenParams("pkg:com.forja.hello"))
                                .get(5, SECONDS)
                                .children())
                .containsExactly(new TreeNode(HELLO, NodeKind.CLASS, "Hello", false));

        var code = h.engine.classCode(new ClassCodeParams(HELLO)).get(30, SECONDS);
        assertThat(code.classId()).isEqualTo(HELLO);
        assertThat(code.code()).contains("public static String greet(String str) {");
        assertThat(code.annotations())
                .contains(
                        new CodeAnnotation(
                                code.code().indexOf("greet"),
                                code.code().indexOf("greet") + 5,
                                NodeKind.METHOD,
                                HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;",
                                true));
    }

    @Test
    void annotationsTravelAsCompactTuples() {
        var gson = new GsonBuilder();
        Main.configureGson(gson);
        var a = new CodeAnnotation(10, 15, NodeKind.METHOD, HELLO + "->greet()V", true);

        String json = gson.create().toJson(a);

        assertThat(json).isEqualTo("[10,15,\"method\",\"" + HELLO + "->greet()V\",true]");
        assertThat(gson.create().fromJson(json, CodeAnnotation.class)).isEqualTo(a);
    }

    @Test
    void requestsNeedAnOpenProject() throws Exception {
        assertThat(errorCode(h.engine.children(new TreeChildrenParams(null))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        assertThat(errorCode(h.engine.classCode(new ClassCodeParams(HELLO))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);

        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        h.engine.closeProject().get(5, SECONDS);

        assertThat(errorCode(h.engine.classCode(new ClassCodeParams(HELLO))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
    }

    @Test
    void unknownNodesAreReportedAsSuch() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        assertThat(errorCode(h.engine.classCode(new ClassCodeParams("Lcom/Nope;"))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.children(new TreeChildrenParams("pkg:nope"))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.classCode(new ClassCodeParams(null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
    }

    @Test
    void unreadableInputsGetReadableErrors() throws Exception {
        var missing =
                h.engine.open(new OpenProjectParams(tmp.resolve("gone.apk").toString(), null));
        assertThat(error(missing).getMessage()).isEqualTo("File not found: gone.apk");
        assertThat(error(missing).getCode()).isEqualTo(ErrorCodes.INPUT_UNREADABLE);

        var folder = h.engine.open(new OpenProjectParams(tmp.toString(), null));
        assertThat(error(folder).getMessage()).endsWith("is a folder, not a file.");

        assertThat(errorCode(h.engine.open(new OpenProjectParams("relative.apk", null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
    }

    private List<ProgressParams> drainUntilEnd() throws InterruptedException {
        var events = new ArrayList<ProgressParams>();
        ProgressParams p;
        do {
            p = h.progress.poll(5, SECONDS);
            assertThat(p).as("progress event").isNotNull();
            events.add(p);
        } while (!WorkDoneProgress.END.equals(p.value().kind()));
        return events;
    }

    private static int errorCode(CompletableFuture<?> future) {
        return error(future).getCode();
    }

    private static org.eclipse.lsp4j.jsonrpc.messages.ResponseError error(
            CompletableFuture<?> future) {
        var thrown =
                assertThatThrownBy(() -> future.get(30, SECONDS))
                        .isInstanceOf(ExecutionException.class)
                        .cause()
                        .isInstanceOf(ResponseErrorException.class)
                        .actual();
        return ((ResponseErrorException) thrown).getResponseError();
    }

    private static String sha256(Path file) throws Exception {
        return HexFormat.of()
                .formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(file)));
    }
}
