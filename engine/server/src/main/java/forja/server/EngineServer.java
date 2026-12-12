package forja.server;

import forja.protocol.EngineInfo;
import forja.protocol.ErrorCodes;
import forja.protocol.InitializeParams;
import forja.protocol.InitializeResult;
import forja.protocol.Methods;
import forja.protocol.ProtocolVersion;
import java.util.concurrent.CompletableFuture;
import java.util.function.IntConsumer;
import org.eclipse.lsp4j.jsonrpc.ResponseErrorException;
import org.eclipse.lsp4j.jsonrpc.services.JsonNotification;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Session methods: {@code initialize}, {@code shutdown} and {@code exit}. */
public final class EngineServer {

    private static final Logger log = LoggerFactory.getLogger(EngineServer.class);

    private final Lifecycle lifecycle;
    private final Tasks tasks;
    private final IntConsumer exit;

    /**
     * @param exit terminates the process with the given code ({@code System::exit} in production)
     */
    public EngineServer(Lifecycle lifecycle, Tasks tasks, IntConsumer exit) {
        this.lifecycle = lifecycle;
        this.tasks = tasks;
        this.exit = exit;
    }

    /** Wires the proxy used to send notifications to the app. */
    public void connect(ForjaClient client) {
        tasks.connect(client);
    }

    @JsonRequest(Methods.INITIALIZE)
    public CompletableFuture<InitializeResult> initialize(InitializeParams params) {
        try {
            ProtocolVersion theirs = negotiate(params);
            if (!lifecycle.markReady()) {
                throw Lifecycle.error(
                        ErrorCodes.INVALID_REQUEST, "The engine is already initialized.");
            }
            var client = params.client();
            log.info(
                    "Session started: client {} {}, protocol {} (engine {})",
                    client == null ? "?" : client.name(),
                    client == null ? "?" : client.version(),
                    theirs,
                    ProtocolVersion.CURRENT);
            return CompletableFuture.completedFuture(
                    new InitializeResult(ProtocolVersion.CURRENT.toString(), engineInfo()));
        } catch (ResponseErrorException e) {
            return CompletableFuture.failedFuture(e);
        }
    }

    @JsonRequest(Methods.SHUTDOWN)
    public CompletableFuture<Object> shutdown() {
        try {
            lifecycle.markShuttingDown();
        } catch (ResponseErrorException e) {
            return CompletableFuture.failedFuture(e);
        }
        log.info("Shutdown requested; cancelling running tasks");
        tasks.cancelAll();
        return CompletableFuture.completedFuture(null);
    }

    @JsonNotification(Methods.EXIT)
    public void exit() {
        int code = lifecycle.exitCode();
        log.info("Exit requested (code {})", code);
        exit.accept(code);
    }

    private static ProtocolVersion negotiate(InitializeParams params) {
        if (params == null || params.protocolVersion() == null) {
            throw Lifecycle.error(ErrorCodes.INVALID_PARAMS, "Missing protocolVersion.");
        }
        ProtocolVersion theirs;
        try {
            theirs = ProtocolVersion.parse(params.protocolVersion());
        } catch (IllegalArgumentException e) {
            throw Lifecycle.error(ErrorCodes.INVALID_PARAMS, e.getMessage());
        }
        if (!ProtocolVersion.CURRENT.isCompatibleWith(theirs)) {
            throw Lifecycle.error(
                    ErrorCodes.PROTOCOL_MISMATCH,
                    "Incompatible protocol: the app speaks "
                            + theirs
                            + " and the engine speaks "
                            + ProtocolVersion.CURRENT
                            + ".");
        }
        return theirs;
    }

    static EngineInfo engineInfo() {
        String version = EngineServer.class.getPackage().getImplementationVersion();
        return new EngineInfo(
                version == null ? "dev" : version,
                Runtime.version().toString(),
                ProcessHandle.current().pid());
    }
}
