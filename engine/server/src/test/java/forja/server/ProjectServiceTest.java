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
import forja.protocol.Range;
import forja.protocol.SymbolSearchParams;
import forja.protocol.TreeChildrenParams;
import forja.protocol.TreeFilterParams;
import forja.protocol.TreeNode;
import forja.protocol.UsagesInParams;
import forja.protocol.UsagesParams;
import forja.protocol.WorkDoneProgress;
import java.io.IOException;
import java.io.RandomAccessFile;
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
import org.junit.jupiter.api.Assumptions;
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
                                "pkg:com.forja.hello",
                                NodeKind.PACKAGE,
                                "com.forja.hello",
                                true,
                                1));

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
                .containsExactly(new TreeNode(HELLO, NodeKind.CLASS, "Hello", true));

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
    void servesTheSmali() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var smali = h.engine.classSmali(new ClassCodeParams(HELLO)).get(30, SECONDS);
        assertThat(smali.classId()).isEqualTo(HELLO);
        int name = smali.code().indexOf("greet(");
        assertThat(smali.code()).contains(".method public static greet(Ljava/lang/String;)");
        assertThat(smali.annotations())
                .contains(
                        new CodeAnnotation(
                                name,
                                name + 5,
                                NodeKind.METHOD,
                                HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;",
                                true));
    }

    @Test
    void filtersTheTreeAndChecksItsParams() throws Exception {
        assertThat(errorCode(h.engine.filter(new TreeFilterParams("hel", null))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var result = h.engine.filter(new TreeFilterParams(" HEL ", null)).get(5, SECONDS);
        assertThat(result.matches()).isEqualTo(1);
        assertThat(result.truncated()).isFalse();
        var hello = result.roots().get(0).children().get(0);
        assertThat(hello.node()).isEqualTo(new TreeNode(HELLO, NodeKind.CLASS, "Hello", true));
        assertThat(hello.match()).isEqualTo(new Range(0, 3));

        for (var bad :
                List.of(
                        new TreeFilterParams(null, null),
                        new TreeFilterParams("  ", null),
                        new TreeFilterParams("x".repeat(201), null),
                        new TreeFilterParams("hel", 0),
                        new TreeFilterParams("hel", 10_001))) {
            assertThat(errorCode(h.engine.filter(bad)))
                    .as("%s", bad)
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
    }

    @Test
    void decompilesNeverHoldTheWorkersOfTheTreeNorTheSmali() throws Exception {
        // Decompiles that never end (jadx cannot stop one): held back here until released.
        var held = new java.util.concurrent.LinkedBlockingQueue<Runnable>();
        try (var engine = new EngineHarness(held::add)) {
            engine.engine
                    .initialize(
                            new InitializeParams(
                                    ProtocolVersion.CURRENT.toString(),
                                    new ClientInfo("test", "0")))
                    .get(5, SECONDS);
            engine.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
            int workers = Runtime.getRuntime().availableProcessors() + 1; // more than the pool
            var decompiles = new ArrayList<CompletableFuture<?>>();
            for (int i = 0; i < workers; i++) {
                decompiles.add(engine.engine.classCode(new ClassCodeParams(HELLO)));
            }
            assertThat(
                            engine.engine
                                    .children(new TreeChildrenParams(null))
                                    .get(5, SECONDS)
                                    .children())
                    .isNotEmpty();
            assertThat(
                            engine.engine
                                    .filter(new TreeFilterParams("hello", null))
                                    .get(5, SECONDS)
                                    .matches())
                    .isEqualTo(1);
            // The smali does not wait for them either (S2-09).
            assertThat(engine.engine.classSmali(new ClassCodeParams(HELLO)).get(5, SECONDS).code())
                    .contains(".class");
            assertThat(decompiles).noneMatch(CompletableFuture::isDone);
            Runnable r;
            while ((r = held.poll(1, SECONDS)) != null) r.run();
            for (var d : decompiles) assertThat(d.get(30, SECONDS)).isNotNull();
        }
    }

    @Test
    void aClassLeftDecompilingNeverKeepsTheNextWaitingEvenOnTwoCores() throws Exception {
        var pool = ProjectService.newDecompilers(2);
        var release = new java.util.concurrent.CountDownLatch(1);
        try {
            pool.submit(() -> {
                release.await(); // the class the user left, still decompiling
                return null;
            });
            assertThat(pool.submit(() -> "next").get(5, SECONDS)).isEqualTo("next");
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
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
        assertThat(errorCode(h.engine.classSmali(new ClassCodeParams("Lcom/Nope;"))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.classSmali(new ClassCodeParams(null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.usages(new UsagesParams("Lcom/Nope;"))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.usages(new UsagesParams(null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.usagesIn(new UsagesInParams(HELLO, "Lcom/Nope;"))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.usagesIn(new UsagesInParams(HELLO, null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        // Resources (S2-10): a file that is not there, and an id that is not a resource's.
        var resource = new forja.protocol.ResourceContentParams("res:AndroidManifest.xml");
        assertThat(errorCode(h.engine.resourceContent(resource)))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.children(new TreeChildrenParams("res:nope/"))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        for (String bad : new String[] {null, HELLO}) {
            assertThat(
                            errorCode(
                                    h.engine.resourceContent(
                                            new forja.protocol.ResourceContentParams(bad))))
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
    }

    @Test
    void servesUsages() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        assertThat(h.engine.usages(new UsagesParams(HELLO)).get(5, SECONDS).classes())
                .containsExactly(new TreeNode(HELLO, NodeKind.CLASS, "Hello", true));
        var in = h.engine.usagesIn(new UsagesInParams(HELLO, HELLO)).get(30, SECONDS);
        assertThat(in.classId()).isEqualTo(HELLO);
    }

    @Test
    void servesSymbolSearches() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var r = h.engine.searchSymbols(new SymbolSearchParams("hel", null)).get(30, SECONDS);
        assertThat(r.hits()).isNotEmpty();
        assertThat(r.hits().getFirst().id()).isEqualTo(HELLO);
        assertThat(r.hits().getFirst().marks()).containsExactly(0, 1, 2);
        assertThat(errorCode(h.engine.searchSymbols(new SymbolSearchParams(" ", null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.searchSymbols(new SymbolSearchParams("x".repeat(65), null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.searchSymbols(new SymbolSearchParams("hel", 0))))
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

    @Test
    void rejectsPathsThatAreNotFiles() throws Exception {
        assertThat(errorCode(h.engine.open(new OpenProjectParams("/", null))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        Assumptions.assumeTrue(Files.exists(Path.of("/dev/null")), "needs /dev/null");
        // A device would be hashed forever (or block): it is refused before reading it.
        var device = error(h.engine.open(new OpenProjectParams("/dev/null", null)));
        assertThat(device.getCode()).isEqualTo(ErrorCodes.INPUT_UNREADABLE);
        assertThat(device.getMessage()).isEqualTo("null is not a regular file.");
    }

    @Test
    void anOpenCancelledOrFailedBeforeLoadingKeepsTheOpenProject() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        var open = h.engine.open(new OpenProjectParams(slowFile().toString(), "slow"));
        awaitPhase("slow", OpenPhase.READING);

        open.cancel(true); // sends $/cancelRequest
        var missing =
                h.engine.open(new OpenProjectParams(tmp.resolve("gone.apk").toString(), null));

        assertThat(errorCode(missing)).isEqualTo(ErrorCodes.INPUT_UNREADABLE);
        assertThat(h.engine.children(new TreeChildrenParams(null)).get(10, SECONDS).children())
                .extracting(TreeNode::id)
                .containsExactly("pkg:com.forja.hello");
    }

    @Test
    void aNewOpenReplacesOneStillPending() throws Exception {
        var first = h.engine.open(new OpenProjectParams(slowFile().toString(), "slow"));
        awaitPhase("slow", OpenPhase.READING);

        var second = h.engine.open(new OpenProjectParams(hello().toString(), null));

        assertThat(errorCode(first)).isEqualTo(ErrorCodes.REQUEST_CANCELLED);
        assertThat(second.get(30, SECONDS).project().name()).isEqualTo("Hello.smali");
    }

    @Test
    void readsRacingWithReopensNeverFailInternally() throws Exception {
        for (int round = 0; round < 10; round++) {
            var open = h.engine.open(new OpenProjectParams(hello().toString(), null));
            var reads = new ArrayList<CompletableFuture<?>>();
            for (int i = 0; i < 20; i++) {
                reads.add(h.engine.classCode(new ClassCodeParams(HELLO)));
                reads.add(h.engine.children(new TreeChildrenParams(null)));
            }
            open.get(30, SECONDS);
            for (CompletableFuture<?> r : reads) {
                try {
                    r.get(30, SECONDS);
                } catch (ExecutionException e) {
                    // Before the first open, or while reopening: "no project", never a crash.
                    assertThat(((ResponseErrorException) e.getCause()).getResponseError().getCode())
                            .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
                }
            }
        }
    }

    /** A sparse file big enough to keep the reading phase busy for a while. */
    private Path slowFile() throws IOException {
        Path file = tmp.resolve("big.apk");
        try (var raf = new RandomAccessFile(file.toFile(), "rw")) {
            raf.setLength(2L << 30);
        }
        return file;
    }

    private void awaitPhase(String token, String phase) throws InterruptedException {
        ProgressParams p;
        do {
            p = h.progress.poll(10, SECONDS);
            assertThat(p).as("progress %s", phase).isNotNull();
        } while (!(token.equals(p.token()) && phase.equals(p.value().message())));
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
