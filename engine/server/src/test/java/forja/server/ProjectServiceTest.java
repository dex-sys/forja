package forja.server;

import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.google.gson.GsonBuilder;
import forja.protocol.ApkSummaryResult;
import forja.protocol.CallEdge;
import forja.protocol.CallNode;
import forja.protocol.CharacterName;
import forja.protocol.CharactersParams;
import forja.protocol.ClassCallsParams;
import forja.protocol.ClassCodeParams;
import forja.protocol.ClientInfo;
import forja.protocol.CodeAnnotation;
import forja.protocol.ErrorCodes;
import forja.protocol.FlowLine;
import forja.protocol.InitializeParams;
import forja.protocol.JadxOptions;
import forja.protocol.MethodCallsParams;
import forja.protocol.MethodCfgParams;
import forja.protocol.MethodSignatureParams;
import forja.protocol.NodeDescribeParams;
import forja.protocol.NodeKind;
import forja.protocol.NodeRenameParams;
import forja.protocol.NodeRenameResult;
import forja.protocol.NoteAnchor;
import forja.protocol.NoteAnchorParams;
import forja.protocol.NotePlacesParams;
import forja.protocol.OpenPhase;
import forja.protocol.OpenProjectParams;
import forja.protocol.ProgressParams;
import forja.protocol.ProtocolVersion;
import forja.protocol.Range;
import forja.protocol.RenameCheck;
import forja.protocol.RenameEntry;
import forja.protocol.RenameRefusal;
import forja.protocol.RenameRefused;
import forja.protocol.RenamesSetParams;
import forja.protocol.ResourceStringsParams;
import forja.protocol.SearchNamesParams;
import forja.protocol.SearchTextParams;
import forja.protocol.SearchTextResult;
import forja.protocol.SymbolHit;
import forja.protocol.SymbolSearchParams;
import forja.protocol.TraceExpandParams;
import forja.protocol.TraceParams;
import forja.protocol.TracePoint;
import forja.protocol.TraceStartParams;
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
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import org.eclipse.lsp4j.jsonrpc.ResponseErrorException;
import org.eclipse.lsp4j.jsonrpc.messages.ResponseErrorCode;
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
    void namesCharactersWithNoProjectOpen() throws Exception {
        var result =
                h.engine
                        .characters(new CharactersParams(List.of(0x410, 0x1D5A0, 0x378)))
                        .get(5, SECONDS);
        assertThat(result.characters())
                .containsExactly(
                        new CharacterName(0x410, "CYRILLIC CAPITAL LETTER A"),
                        new CharacterName(0x1D5A0, "MATHEMATICAL SANS-SERIF CAPITAL A"),
                        new CharacterName(0x378, "UNASSIGNED"));
    }

    @Test
    void refusesBadCodePoints() {
        var tooMany = java.util.Collections.nCopies(65, 65);
        for (var points : List.of(List.<Integer>of(), tooMany, List.of(-1), List.of(0x110000))) {
            assertThatThrownBy(
                            () -> h.engine.characters(new CharactersParams(points)).get(5, SECONDS))
                    .isInstanceOf(ExecutionException.class)
                    .cause()
                    .isInstanceOfSatisfying(
                            ResponseErrorException.class,
                            e ->
                                    assertThat(e.getResponseError().getCode())
                                            .isEqualTo(ErrorCodes.INVALID_PARAMS));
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
        // How far it is comes apart, in whole numbers, each once.
        assertThat(events)
                .extracting(p -> p.value().percentage())
                .filteredOn(Objects::nonNull)
                .isNotEmpty()
                .doesNotHaveDuplicates()
                .isSorted()
                .last()
                .isEqualTo(94);
        events.removeIf(p -> p.value().percentage() != null);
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

    /** Holds the open project as a class that does not end does, until {@code release}. */
    private CompletableFuture<Void> decompiling(CountDownLatch release) throws Exception {
        var holds = new CountDownLatch(1);
        var held =
                CompletableFuture.runAsync(
                        () ->
                                h.projects.withProject(p -> {
                                    holds.countDown();
                                    return waitFor(release);
                                }),
                        r -> new Thread(r).start());
        assertThat(holds.await(5, SECONDS)).isTrue();
        return held;
    }

    private static Void waitFor(CountDownLatch release) {
        try {
            release.await();
            return null;
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void anotherFileDoesNotWaitForeverForAClassThatDoesNotEnd() throws Exception {
        var file = new OpenProjectParams(hello().toString(), null);
        h.engine.open(file).get(30, SECONDS);
        var release = new CountDownLatch(1);
        try {
            decompiling(release);
            assertThat(errorCode(h.engine.open(file))).isEqualTo(ErrorCodes.PROJECT_BUSY);
            // The project of before stays: the app opens the file in another engine.
            assertThat(h.engine.children(new TreeChildrenParams(null)).get(5, SECONDS).children())
                    .isNotEmpty();
        } finally {
            release.countDown();
        }
        assertThat(h.engine.open(file).get(30, SECONDS).roots()).isNotEmpty();
    }

    @Test
    void anotherFileWaitsForAClassThatEndsSoon() throws Exception {
        var file = new OpenProjectParams(hello().toString(), null);
        h.engine.open(file).get(30, SECONDS);
        var release = new CountDownLatch(1);
        var held = decompiling(release);
        var open = h.engine.open(file);
        Thread.sleep(300);
        assertThat(open).isNotDone();
        // What is asked meanwhile does not begin, or it would be waited for too.
        assertThat(errorCode(h.engine.children(new TreeChildrenParams(null))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        release.countDown();
        assertThat(open.get(30, SECONDS).roots()).isNotEmpty();
        held.get(5, SECONDS);
    }

    @Test
    void aRenameThatWaitsCanBeCancelledAndChangesNothing() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        String greet = HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;";
        var holds = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        // Nothing can be renamed while another rename is changing names.
        var other =
                CompletableFuture.runAsync(
                        () ->
                                h.projects.withProject(p ->
                                        p.rename(
                                                HELLO,
                                                "Other",
                                                () -> {},
                                                () -> {
                                                    holds.countDown();
                                                    waitFor(release);
                                                })),
                        r -> new Thread(r).start());
        try {
            assertThat(holds.await(5, SECONDS)).isTrue();
            var rename = h.engine.rename(new NodeRenameParams(greet, "salute"));
            Thread.sleep(300);
            assertThat(rename).isNotDone();
            h.cancel(3); // initialize, open and this one
            assertThat(errorCode(rename)).isEqualTo(ErrorCodes.REQUEST_CANCELLED);
        } finally {
            release.countDown();
        }
        other.get(5, SECONDS);
        String code = h.engine.classCode(new ClassCodeParams(HELLO)).get(30, SECONDS).code();
        assertThat(code).contains("class Other", "greet(").doesNotContain("salute");
    }

    @Test
    void aRenameThatHasBegunIsAnsweredThoughItIsCancelled() {
        var answer = new ProjectService.RenameAnswer();
        var task = new CompletableFuture<NodeRenameResult>();
        answer.follow(task);
        answer.begin();
        assertThat(answer.cancel(true)).isFalse();
        assertThat(task).isNotCancelled();
        var done = new NodeRenameResult("salute", null, List.of(), List.of());
        task.complete(done);
        assertThat(answer.join()).isEqualTo(done);

        var waiting = new ProjectService.RenameAnswer();
        waiting.follow(new CompletableFuture<>());
        assertThat(waiting.cancel(true)).isTrue();
        assertThatThrownBy(waiting::begin)
                .isInstanceOf(java.util.concurrent.CancellationException.class);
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
    void servesTheStrings() throws Exception {
        var ask = new ResourceStringsParams("", 0);
        assertThat(errorCode(h.engine.strings(ask))).isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var none = h.engine.strings(ask).get(30, SECONDS);
        assertThat(none.locales()).isEmpty();
        assertThat(none.strings()).isEmpty();
        for (var bad :
                new ResourceStringsParams[] {
                    null, new ResourceStringsParams(null, 0), new ResourceStringsParams("", -1)
                }) {
            assertThat(errorCode(h.engine.strings(bad))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
    }

    @Test
    void servesTheSummary() throws Exception {
        assertThat(errorCode(h.engine.summary())).isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        var open = new OpenProjectParams(hello().toString(), null);
        h.engine.open(open).get(30, SECONDS);
        // A loose .smali has no Manifest.
        assertThat(h.engine.summary().get(30, SECONDS))
                .isEqualTo(ApkSummaryResult.without(ApkSummaryResult.NONE));

        // Another project opens while it waits for a worker: its answer would be of the old one.
        var release = new java.util.concurrent.CountDownLatch(1);
        try {
            int busy = Runtime.getRuntime().availableProcessors() + 2; // more than the pool
            for (int i = 0; i < busy; i++) {
                h.workers.submit(() -> {
                    release.await();
                    return null;
                });
            }
            var summary = h.engine.summary();
            h.engine.open(open).get(30, SECONDS);
            assertThat(errorCode(summary)).isEqualTo(ResponseErrorCode.RequestCancelled.getValue());
        } finally {
            release.countDown();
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
    void opensWithTheJadxOptionsAsked() throws Exception {
        Path small = tmp.resolve("a.smali");
        Files.writeString(small, ".class public La/b/a;\n.super Ljava/lang/Object;\n");
        var deobfuscate = new JadxOptions(true, "warn", true);
        for (JadxOptions options : new JadxOptions[] {null, JadxOptions.DEFAULTS, deobfuscate}) {
            var open = new OpenProjectParams(small.toString(), null, options);
            h.engine.open(open).get(30, SECONDS);
            String code =
                    h.engine.classCode(new ClassCodeParams("La/b/a;")).get(30, SECONDS).code();
            assertThat(code.contains("class a ")).isEqualTo(options != deobfuscate);
        }
        for (String level : new String[] {null, "", "INFO", "none", "user_only"}) {
            var open =
                    new OpenProjectParams(
                            small.toString(), null, new JadxOptions(false, level, true));
            assertThat(errorCode(h.engine.open(open))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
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

    private static SearchTextParams text(String query, String scope, int from, int to) {
        return new SearchTextParams(query, false, false, false, scope, from, to);
    }

    private static SearchNamesParams names(String query, Integer limit) {
        return new SearchNamesParams(query, false, false, false, limit);
    }

    @Test
    void searchesNamesAndText() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        assertThat(h.engine.searchNames(names("gree", null)).get(30, SECONDS).hits())
                .extracting(SymbolHit::name)
                .containsExactly("greet");
        var r = h.engine.searchText(text("greet", SearchTextParams.CODE, 0, 256)).get(30, SECONDS);
        assertThat(r.total()).isEqualTo(1);
        assertThat(r.next()).isEqualTo(1);
        assertThat(r.failed()).isZero();
        assertThat(r.groups()).hasSize(1);
        assertThat(r.groups().getFirst().node().id()).isEqualTo(HELLO);
        assertThat(r.groups().getFirst().places()).isNotEmpty();
        var none =
                h.engine
                        .searchText(text("greet", SearchTextParams.RESOURCES, 0, 1))
                        .get(30, SECONDS);
        assertThat(none).isEqualTo(new SearchTextResult(List.of(), 0, 0, 0, 0));
        // Spaces are searched, not stripped.
        assertThat(
                        h.engine
                                .searchText(text(" greet", SearchTextParams.CODE, 0, 1))
                                .get(30, SECONDS)
                                .groups()
                                .getFirst()
                                .places()
                                .getFirst()
                                .from())
                .isPositive();
    }

    @Test
    void searchRefusesBadParams() throws Exception {
        String code = SearchTextParams.CODE;
        for (String query : new String[] {null, "", "  ", "a\nb", "a\rb", "a".repeat(513)}) {
            assertThat(errorCode(h.engine.searchNames(names(query, null))))
                    .as("names %s", query)
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
            assertThat(errorCode(h.engine.searchText(text(query, code, 0, 1))))
                    .as("text %s", query)
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        assertThat(errorCode(h.engine.searchNames(null))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.searchText(null))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        for (int limit : new int[] {0, 2_001}) {
            assertThat(errorCode(h.engine.searchNames(names("a", limit))))
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        for (String scope : new String[] {null, "", "names"}) {
            assertThat(errorCode(h.engine.searchText(text("a", scope, 0, 1))))
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        int[][] slices = {{-1, 1}, {1, 1}, {2, 1}, {0, 257}, {0, 0}};
        for (int[] s : slices) {
            assertThat(errorCode(h.engine.searchText(text("a", code, s[0], s[1]))))
                    .as("from %s to %s", s[0], s[1])
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        String message = "Not a valid regular expression: Unclosed group near index 2";
        assertThat(
                        error(
                                        h.engine.searchNames(
                                                new SearchNamesParams("(a", false, false, true, 1)))
                                .getMessage())
                .isEqualTo(message);
        assertThat(
                        error(
                                        h.engine.searchText(
                                                new SearchTextParams(
                                                        "(a", false, false, true, code, 0, 1)))
                                .getMessage())
                .isEqualTo(message);
    }

    @Test
    void searchNeedsAProject() {
        assertThat(errorCode(h.engine.searchNames(names("a", null))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        assertThat(errorCode(h.engine.searchText(text("a", SearchTextParams.CODE, 0, 1))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
    }

    @Test
    void tracesAValueAndFindsItInTheCode() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        var code = h.engine.classCode(new ClassCodeParams(HELLO)).get(30, SECONDS);
        CodeAnnotation param =
                code.annotations().stream()
                        .filter(a -> a.declaration() && a.kind().equals(NodeKind.LOCAL))
                        .findFirst()
                        .orElseThrow();
        var started =
                h.engine
                        .startTrace(
                                new TraceStartParams(HELLO, param.nodeId(), param.start(), null))
                        .get(30, SECONDS);
        assertThat(started.done()).isTrue();
        var origin = started.nodes().getFirst();
        assertThat(origin.origin()).isTrue();
        var place = h.engine.tracePlace(origin.enter()).get(30, SECONDS);
        assertThat(place.classId()).isEqualTo(HELLO);
        assertThat(place.view()).isEqualTo("java");
        assertThat(place.place().start()).isEqualTo(param.start());

        var trace = new TraceParams(started.trace());
        assertThat(h.engine.continueTrace(trace).get(30, SECONDS)).isEqualTo(started);
        var all = new TraceExpandParams(started.trace(), null, null);
        assertThat(h.engine.expandTrace(all).get(30, SECONDS)).isEqualTo(started);
        h.engine.closeTrace(trace).get(30, SECONDS);
        assertThat(errorCode(h.engine.continueTrace(trace))).isEqualTo(ErrorCodes.TRACE_NOT_FOUND);
        assertThat(errorCode(h.engine.expandTrace(all))).isEqualTo(ErrorCodes.TRACE_NOT_FOUND);
    }

    @Test
    void traceRefusesBadParams() throws Exception {
        assertThat(errorCode(h.engine.startTrace(new TraceStartParams(HELLO, "local:1", 1, null))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        for (var params :
                new TraceStartParams[] {
                    null,
                    new TraceStartParams(null, "local:1", 1, null),
                    new TraceStartParams(HELLO, "local:1", -1, null),
                    new TraceStartParams(HELLO, "local:1", 1, 0),
                    new TraceStartParams(HELLO, "local:1", 1, 2_001)
                }) {
            assertThat(errorCode(h.engine.startTrace(params)))
                    .as("%s", params)
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        assertThat(errorCode(h.engine.startTrace(new TraceStartParams(HELLO, "local:1", 1, null))))
                .isEqualTo(ErrorCodes.TRACE_NOT_FOUND);
        assertThat(errorCode(h.engine.startTrace(new TraceStartParams(HELLO, null, 1, null))))
                .isEqualTo(ErrorCodes.TRACE_NOT_FOUND);
        assertThat(errorCode(h.engine.startTrace(new TraceStartParams("La/B;", "local:1", 1, 5))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        assertThat(errorCode(h.engine.continueTrace(null))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.closeTrace(null))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.expandTrace(null))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        for (int more : new int[] {0, 2_001}) {
            assertThat(errorCode(h.engine.expandTrace(new TraceExpandParams(1, null, more))))
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        assertThat(errorCode(h.engine.tracePlace(new TracePoint(null, 0))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.tracePlace(new TracePoint("La/B;->c()V", 0))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
    }

    @Test
    void servesTheCallsOfAClass() throws Exception {
        assertThat(errorCode(h.engine.classCalls(new ClassCallsParams(HELLO))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var calls = h.engine.classCalls(new ClassCallsParams(HELLO)).get(30, SECONDS);
        assertThat(calls.classId()).isEqualTo(HELLO);
        assertThat(calls.nodes())
                .extracting(CallNode::id)
                .contains(HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;");
        assertThat(calls.edges()).extracting(CallEdge::kind).containsOnly(CallEdge.CALL);
        assertThat(calls.left()).isZero();

        for (var params : new ClassCallsParams[] {null, new ClassCallsParams(null)}) {
            assertThat(errorCode(h.engine.classCalls(params))).isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        for (String id : new String[] {"LNope;", "nope", HELLO + "-><init>()V"}) {
            assertThat(errorCode(h.engine.classCalls(new ClassCallsParams(id))))
                    .as(id)
                    .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        }
    }

    @Test
    void servesTheSignatureOfAMethod() throws Exception {
        String greet = HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;";
        var ask = new MethodSignatureParams(greet);
        assertThat(errorCode(h.engine.methodSignature(ask))).isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var signature = h.engine.methodSignature(ask).get(30, SECONDS);
        assertThat(signature.name()).isEqualTo("greet");
        assertThat(signature.params()).containsExactly("java.lang.String");
        assertThat(signature.returns()).isEqualTo("java.lang.String");

        for (var params : new MethodSignatureParams[] {null, new MethodSignatureParams(null)}) {
            assertThat(errorCode(h.engine.methodSignature(params)))
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        for (String id : new String[] {"nope", "LNope;->a()V", HELLO, HELLO + "->nope()V"}) {
            assertThat(errorCode(h.engine.methodSignature(new MethodSignatureParams(id))))
                    .as(id)
                    .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        }
    }

    @Test
    void servesTheCallsAroundAFunction() throws Exception {
        String greet = HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;";
        var ask = new MethodCallsParams(List.of(greet), greet, "callees", 25);
        assertThat(errorCode(h.engine.methodCalls(ask))).isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var calls = h.engine.methodCalls(ask).get(30, SECONDS);
        assertThat(calls.nodes().getFirst().id()).isEqualTo(greet);
        assertThat(calls.nodes().getFirst().callees()).isEqualTo(calls.nodes().size() - 1);
        var only =
                h.engine
                        .methodCalls(new MethodCallsParams(List.of(greet), null, null, 0))
                        .get(30, SECONDS);
        assertThat(only.nodes()).hasSize(1);

        var many = java.util.Collections.nCopies(501, greet);
        for (var params :
                new MethodCallsParams[] {
                    null,
                    new MethodCallsParams(null, null, null, 0),
                    new MethodCallsParams(List.of(), null, null, 0),
                    new MethodCallsParams(java.util.Arrays.asList(greet, null), null, null, 0),
                    new MethodCallsParams(many, null, null, 0),
                    new MethodCallsParams(List.of(greet), HELLO + "-><init>()V", "callers", 25),
                    new MethodCallsParams(List.of(greet), greet, "both", 25),
                    new MethodCallsParams(List.of(greet), greet, "callers", 0),
                    new MethodCallsParams(List.of(greet), greet, "callers", 101)
                }) {
            assertThat(errorCode(h.engine.methodCalls(params)))
                    .as(String.valueOf(params))
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        var unknown = new MethodCallsParams(List.of(HELLO + "->nope()V"), null, null, 0);
        assertThat(errorCode(h.engine.methodCalls(unknown))).isEqualTo(ErrorCodes.NODE_NOT_FOUND);
    }

    @Test
    void anotherProjectDoesNotWaitForTheCallsOfThisOne() throws Exception {
        var held = new java.util.concurrent.LinkedBlockingQueue<Runnable>();
        try (var engine = new EngineHarness(null, held::add)) {
            engine.engine
                    .initialize(
                            new InitializeParams(
                                    ProtocolVersion.CURRENT.toString(),
                                    new ClientInfo("test", "0")))
                    .get(5, SECONDS);
            var open = new OpenProjectParams(hello().toString(), null);
            engine.engine.open(open).get(30, SECONDS);
            var calls = engine.engine.classCalls(new ClassCallsParams(HELLO));
            var around =
                    engine.engine.methodCalls(
                            new MethodCallsParams(
                                    List.of(
                                            HELLO
                                                    + "->greet(Ljava/lang/String;)Ljava/lang/String;"),
                                    null,
                                    null,
                                    0));
            Runnable task = held.poll(5, SECONDS);
            assertThat(task).isNotNull();
            // One that cannot be opened leaves it alone.
            var missing = new OpenProjectParams(tmp.resolve("gone.apk").toString(), null);
            assertThat(errorCode(engine.engine.open(missing)))
                    .isEqualTo(ErrorCodes.INPUT_UNREADABLE);
            assertThat(calls).isNotDone();
            assertThat(around).isNotDone();
            engine.engine.open(open).get(30, SECONDS);
            assertThat(errorCode(calls)).isEqualTo(ResponseErrorCode.RequestCancelled.getValue());
            assertThat(errorCode(around)).isEqualTo(ResponseErrorCode.RequestCancelled.getValue());
            task.run();
        }
    }

    @Test
    void servesWhatNotesAreTiedTo() throws Exception {
        String greet = HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;";
        var anchors = List.of(new NoteAnchor(greet, null));
        assertThat(errorCode(h.engine.noteAnchor(new NoteAnchorParams(HELLO, "java", 0))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        for (String view : List.of("java", "smali")) {
            var places =
                    h.engine
                            .notePlaces(new NotePlacesParams(HELLO, view, anchors))
                            .get(30, SECONDS);
            var place = places.places().getFirst();
            assertThat(place.exact()).isTrue();
            var anchor =
                    h.engine
                            .noteAnchor(new NoteAnchorParams(HELLO, view, place.start()))
                            .get(30, SECONDS);
            assertThat(anchor).isEqualTo(anchors.getFirst());
        }
        var nodes =
                h.engine
                        .describe(new NodeDescribeParams(List.of(greet, "LNope;")))
                        .get(30, SECONDS);
        assertThat(nodes.nodes().get(0).name()).isEqualTo("greet");
        assertThat(nodes.nodes().get(1)).isNull();
    }

    @Test
    void renamesOverTheProtocol() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        String greet = HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;";

        var renamed = h.engine.rename(new NodeRenameParams(greet, "salute")).get(30, SECONDS);
        assertThat(renamed.name()).isEqualTo("salute");
        assertThat(renamed.refused()).isNull();
        assertThat(renamed.changed()).contains(HELLO);
        assertThat(h.engine.classCode(new ClassCodeParams(HELLO)).get(30, SECONDS).code())
                .contains("String salute(String");
        var back = h.engine.rename(new NodeRenameParams(greet, null)).get(30, SECONDS);
        assertThat(back.name()).isEqualTo("greet");

        var refused = h.engine.rename(new NodeRenameParams(greet, "int")).get(30, SECONDS);
        assertThat(refused.refused().reason()).isEqualTo(RenameRefusal.RESERVED_WORD);

        var all = List.of(new RenameEntry(greet, "hail"), new RenameEntry("LNope;", "Some"));
        assertThat(h.engine.setRenames(new RenamesSetParams(all)).get(30, SECONDS).refused())
                .containsExactly(new RenameRefused("LNope;", RenameRefusal.UNKNOWN));

        assertThat(h.engine.checkRenames(new RenamesSetParams(all)).get(30, SECONDS).checked())
                .containsExactly(
                        new RenameCheck(greet, List.of(), null),
                        new RenameCheck("LNope;", List.of(), RenameRefusal.UNKNOWN));

        var tooMany = java.util.Collections.nCopies(10_001, new RenameEntry(greet, "a"));
        for (var future :
                List.of(
                        h.engine.rename(null),
                        h.engine.rename(new NodeRenameParams(null, "a")),
                        h.engine.setRenames(null),
                        h.engine.setRenames(new RenamesSetParams(null)),
                        h.engine.setRenames(new RenamesSetParams(tooMany)),
                        h.engine.checkRenames(null),
                        h.engine.checkRenames(new RenamesSetParams(tooMany)),
                        h.engine.setRenames(
                                new RenamesSetParams(List.of(new RenameEntry(null, "a")))))) {
            assertThat(errorCode(future)).isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
    }

    @Test
    void noteRequestsRefuseBadParams() throws Exception {
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
        var tooMany = java.util.Collections.nCopies(10_001, new NoteAnchor(HELLO, null));
        var negative = List.of(new NoteAnchor(HELLO, -1));
        for (var future :
                List.of(
                        h.engine.noteAnchor(null),
                        h.engine.noteAnchor(new NoteAnchorParams(null, "java", 0)),
                        h.engine.noteAnchor(new NoteAnchorParams(HELLO, "xml", 0)),
                        h.engine.noteAnchor(new NoteAnchorParams(HELLO, "java", -1)),
                        h.engine.notePlaces(null),
                        h.engine.notePlaces(new NotePlacesParams(HELLO, "java", null)),
                        h.engine.notePlaces(new NotePlacesParams(HELLO, "Java", List.of())),
                        h.engine.notePlaces(new NotePlacesParams(HELLO, "java", tooMany)),
                        h.engine.notePlaces(new NotePlacesParams(HELLO, "java", negative)),
                        h.engine.describe(null),
                        h.engine.describe(new NodeDescribeParams(null)),
                        h.engine.describe(
                                new NodeDescribeParams(java.util.Arrays.asList(HELLO, null))))) {
            assertThat(errorCode(future)).isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        assertThat(errorCode(h.engine.noteAnchor(new NoteAnchorParams("LNope;", "java", 0))))
                .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
    }

    @Test
    void servesTheFlowOfAMethod() throws Exception {
        String greet = HELLO + "->greet(Ljava/lang/String;)Ljava/lang/String;";
        assertThat(errorCode(h.engine.methodCfg(new MethodCfgParams(greet, "java"))))
                .isEqualTo(ErrorCodes.PROJECT_NOT_OPEN);
        h.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);

        var smali = h.engine.methodCfg(new MethodCfgParams(greet, "smali")).get(30, SECONDS);
        assertThat(smali.methodId()).isEqualTo(greet);
        assertThat(smali.classId()).isEqualTo(HELLO);
        assertThat(smali.left()).isZero();
        assertThat(smali.edges()).isEmpty();
        var block = smali.blocks().getFirst();
        assertThat(block.exit()).isTrue();
        assertThat(block.lines().getFirst().text()).isEqualTo("const-string v0, \"Hello, \"");
        assertThat(block.lines().getFirst().view()).isEqualTo("smali");
        var java = h.engine.methodCfg(new MethodCfgParams(greet, "java")).get(30, SECONDS);
        assertThat(java.blocks().getFirst().lines())
                .extracting(FlowLine::view)
                .containsOnly("java");
    }

    @Test
    void methodCfgRefusesBadParams() throws Exception {
        Path empty =
                Files.writeString(
                        tmp.resolve("Empty.smali"),
                        ".class public abstract LEmpty;\n.super Ljava/lang/Object;\n"
                                + ".method public abstract run()V\n.end method\n");
        h.engine.open(new OpenProjectParams(empty.toString(), null)).get(30, SECONDS);
        for (var params :
                new MethodCfgParams[] {
                    null,
                    new MethodCfgParams(null, "java"),
                    new MethodCfgParams("LEmpty;->run()V", null),
                    new MethodCfgParams("LEmpty;->run()V", "Java"),
                    new MethodCfgParams("LEmpty;->run()V", "dex")
                }) {
            assertThat(errorCode(h.engine.methodCfg(params)))
                    .as("%s", params)
                    .isEqualTo(ErrorCodes.INVALID_PARAMS);
        }
        for (String id : new String[] {"LEmpty;->nope()V", "LNope;->run()V", "LEmpty;"}) {
            assertThat(errorCode(h.engine.methodCfg(new MethodCfgParams(id, "smali"))))
                    .as(id)
                    .isEqualTo(ErrorCodes.NODE_NOT_FOUND);
        }
        var noCode = error(h.engine.methodCfg(new MethodCfgParams("LEmpty;->run()V", "smali")));
        assertThat(noCode.getCode()).isEqualTo(ErrorCodes.NO_CODE);
        assertThat(noCode.getMessage()).isEqualTo("It has no code.");
    }

    @Test
    void theJavaFlowWaitsWithTheDecompilesAndCanBeCancelled() throws Exception {
        var held = new java.util.concurrent.LinkedBlockingQueue<Runnable>();
        try (var engine = new EngineHarness(held::add)) {
            engine.engine
                    .initialize(
                            new InitializeParams(
                                    ProtocolVersion.CURRENT.toString(),
                                    new ClientInfo("test", "0")))
                    .get(5, SECONDS);
            engine.engine.open(new OpenProjectParams(hello().toString(), null)).get(30, SECONDS);
            String init = HELLO + "-><init>()V";
            var java = engine.engine.methodCfg(new MethodCfgParams(init, "java"));
            Runnable task = held.poll(5, SECONDS);
            assertThat(task).isNotNull();
            // The smali one does not wait behind it.
            assertThat(
                            engine.engine
                                    .methodCfg(new MethodCfgParams(init, "smali"))
                                    .get(5, SECONDS)
                                    .blocks())
                    .hasSize(1);
            assertThat(java).isNotDone();
            engine.cancel(3); // initialize, open and this one
            assertThat(errorCode(java)).isEqualTo(ResponseErrorCode.RequestCancelled.getValue());
            task.run();
            assertThat(held).isEmpty();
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
