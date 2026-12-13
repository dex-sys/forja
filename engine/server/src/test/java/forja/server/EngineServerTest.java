package forja.server;

import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.protocol.ClientInfo;
import forja.protocol.ErrorCodes;
import forja.protocol.InitializeParams;
import forja.protocol.ProgressParams;
import forja.protocol.ProtocolVersion;
import forja.protocol.WorkDoneProgress;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import org.eclipse.lsp4j.jsonrpc.ResponseErrorException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class EngineServerTest {

    private static final ClientInfo CLIENT = new ClientInfo("test", "0");

    private EngineHarness h;

    @BeforeEach
    void start() throws Exception {
        h = new EngineHarness();
    }

    @AfterEach
    void stop() throws Exception {
        h.close();
    }

    private void initialize() throws Exception {
        h.engine
                .initialize(new InitializeParams(ProtocolVersion.CURRENT.toString(), CLIENT))
                .get(5, SECONDS);
    }

    private static int errorCode(CompletableFuture<?> future) {
        var thrown =
                assertThatThrownBy(() -> future.get(5, SECONDS))
                        .isInstanceOf(ExecutionException.class)
                        .cause()
                        .isInstanceOf(ResponseErrorException.class)
                        .actual();
        return ((ResponseErrorException) thrown).getResponseError().getCode();
    }

    @Test
    void initializeReturnsProtocolVersionAndEngineInfo() throws Exception {
        var result = h.engine.initialize(new InitializeParams("0.7", CLIENT)).get(5, SECONDS);

        assertThat(result.protocolVersion()).isEqualTo(ProtocolVersion.CURRENT.toString());
        assertThat(result.engine().pid()).isEqualTo(ProcessHandle.current().pid());
        assertThat(result.engine().javaVersion()).isEqualTo(Runtime.version().toString());
        assertThat(h.lifecycle.state()).isEqualTo(Lifecycle.State.READY);
    }

    @Test
    void incompatibleMajorVersionIsRejectedAndSessionStaysUninitialized() {
        int major = ProtocolVersion.CURRENT.major() + 1;
        var future = h.engine.initialize(new InitializeParams(major + ".0", CLIENT));

        assertThat(errorCode(future)).isEqualTo(ErrorCodes.PROTOCOL_MISMATCH);
        assertThat(h.lifecycle.state()).isEqualTo(Lifecycle.State.CREATED);
    }

    @Test
    void malformedOrMissingVersionIsInvalidParams() {
        assertThat(errorCode(h.engine.initialize(new InitializeParams("one", CLIENT))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
        assertThat(errorCode(h.engine.initialize(new InitializeParams(null, CLIENT))))
                .isEqualTo(ErrorCodes.INVALID_PARAMS);
    }

    @Test
    void secondInitializeIsInvalidRequest() throws Exception {
        initialize();
        var again = h.engine.initialize(new InitializeParams("0.1", CLIENT));
        assertThat(errorCode(again)).isEqualTo(ErrorCodes.INVALID_REQUEST);
    }

    @Test
    void requestsBeforeInitializeAreRejected() {
        var count = h.engine.count(new TestService.CountParams(1, 0, null));
        assertThat(errorCode(count)).isEqualTo(ErrorCodes.SERVER_NOT_INITIALIZED);
        assertThat(errorCode(h.engine.shutdown())).isEqualTo(ErrorCodes.SERVER_NOT_INITIALIZED);
    }

    @Test
    void progressIsReportedFromBeginToEnd() throws Exception {
        initialize();

        int result = h.engine.count(new TestService.CountParams(4, 1, "tok-1")).get(5, SECONDS);

        assertThat(result).isEqualTo(4);
        List<ProgressParams> events = drainUntilEnd();
        assertThat(events).allSatisfy(p -> assertThat(p.token()).isEqualTo("tok-1"));
        assertThat(events)
                .extracting(p -> p.value().kind())
                .containsExactly("begin", "report", "report", "report", "report", "end");
        assertThat(events.getFirst().value().title()).isEqualTo("Counting");
        assertThat(events.subList(1, 5))
                .extracting(p -> p.value().percentage())
                .containsExactly(25, 50, 75, 100);
        assertThat(events.getLast().value().message()).isEqualTo("done");
    }

    @Test
    void noProgressWithoutToken() throws Exception {
        initialize();
        h.engine.count(new TestService.CountParams(2, 1, null)).get(5, SECONDS);
        assertThat(h.progress.poll(200, java.util.concurrent.TimeUnit.MILLISECONDS)).isNull();
    }

    @Test
    void cancelRequestStopsTheTask() throws Exception {
        initialize();
        var future = h.engine.count(new TestService.CountParams(1_000, 10, "tok-c"));
        // Wait until the task is really running on the engine.
        assertThat(h.progress.poll(5, SECONDS).value().kind()).isEqualTo("begin");
        assertThat(h.progress.poll(5, SECONDS).value().kind()).isEqualTo("report");

        future.cancel(true); // lsp4j sends $/cancelRequest

        assertThatThrownBy(future::join).isInstanceOf(CancellationException.class);
        List<ProgressParams> rest = drainUntilEnd();
        assertThat(rest.getLast().value()).isEqualTo(WorkDoneProgress.end("cancelled"));
        assertThat(rest.size()).as("steps run after the cancel").isLessThan(50);
    }

    @Test
    void unexpectedFailureBecomesReadableInternalError() throws Exception {
        initialize();
        var future = h.engine.fail();

        assertThat(errorCode(future)).isEqualTo(ErrorCodes.INTERNAL_ERROR);
        assertThatThrownBy(future::get)
                .cause()
                .hasMessage("Internal engine error in 'Failing': boom");
    }

    @Test
    void stackOverflowIsReportedAsFailedNotCancelled() throws Exception {
        initialize();
        var future = h.engine.overflow();

        assertThat(errorCode(future)).isEqualTo(ErrorCodes.INTERNAL_ERROR);
        assertThatThrownBy(future::get)
                .cause()
                .hasMessage("Internal engine error in 'Recursing': StackOverflowError");
        assertThat(drainUntilEnd().getLast().value()).isEqualTo(WorkDoneProgress.end("failed"));
    }

    @Test
    void shutdownThenExitEndsWithCodeZero() throws Exception {
        initialize();
        h.engine.shutdown().get(5, SECONDS);

        var late = h.engine.count(new TestService.CountParams(1, 0, null));
        assertThat(errorCode(late)).isEqualTo(ErrorCodes.INVALID_REQUEST);

        h.engine.exit();
        assertThat(h.exitCodes.poll(5, SECONDS)).isZero();
    }

    @Test
    void exitWithoutShutdownEndsWithCodeOne() throws Exception {
        initialize();
        h.engine.exit();
        assertThat(h.exitCodes.poll(5, SECONDS)).isEqualTo(1);
    }

    @Test
    void shutdownCancelsRunningTasks() throws Exception {
        initialize();
        var future = h.engine.count(new TestService.CountParams(1_000, 10, "tok-s"));
        assertThat(h.progress.poll(5, SECONDS).value().kind()).isEqualTo("begin");

        h.engine.shutdown().get(5, SECONDS);

        assertThat(errorCode(future)).isEqualTo(ErrorCodes.REQUEST_CANCELLED);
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
}
