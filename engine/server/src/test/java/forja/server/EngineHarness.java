package forja.server;

import forja.adapter.JadxProject;
import forja.protocol.ProgressParams;
import java.io.IOException;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import org.eclipse.lsp4j.jsonrpc.Launcher;
import org.eclipse.lsp4j.jsonrpc.RemoteEndpoint;
import org.eclipse.lsp4j.jsonrpc.messages.CancelParams;

/** An in-process engine connected to a test client through pipes, with no subprocess. */
final class EngineHarness implements AutoCloseable {

    final Lifecycle lifecycle = new Lifecycle();
    final BlockingQueue<ProgressParams> progress = new LinkedBlockingQueue<>();
    final BlockingQueue<Integer> exitCodes = new LinkedBlockingQueue<>();
    final EngineApi engine;

    /** The shared workers: a test may keep them busy. */
    final ExecutorService workers = Main.newWorkerPool();

    private final Future<Void> serverListening;
    private final Future<Void> clientListening;
    private final RemoteEndpoint toEngine;
    private final PipedOutputStream toServer;
    private final PipedOutputStream toClient;

    EngineHarness() throws IOException {
        this(null, null);
    }

    EngineHarness(Executor decompilers) throws IOException {
        this(decompilers, null);
    }

    /** With threads for {@code class/code} and {@code class/calls}; the engine's own if null. */
    EngineHarness(Executor decompilers, Executor tracer) throws IOException {
        var serverIn = new PipedInputStream(1 << 16);
        var clientIn = new PipedInputStream(1 << 16);
        toServer = new PipedOutputStream(serverIn);
        toClient = new PipedOutputStream(clientIn);

        var tasks = new Tasks(lifecycle, workers);
        var server = new EngineServer(lifecycle, tasks, exitCodes::add);
        Launcher<ForjaClient> serverLauncher =
                Main.launcher(
                        List.of(
                                server,
                                new ProjectService(
                                        tasks,
                                        JadxProject.Options.defaults(),
                                        decompilers == null
                                                ? ProjectService.newDecompilers(2)
                                                : decompilers,
                                        tracer == null ? ProjectService.newTracer() : tracer),
                                new TextService(tasks),
                                new TestService(tasks)),
                        serverIn,
                        toClient);
        server.connect(serverLauncher.getRemoteProxy());

        ForjaClient client = progress::add;
        Launcher<EngineApi> clientLauncher =
                new Launcher.Builder<EngineApi>()
                        .setLocalService(client)
                        .setRemoteInterface(EngineApi.class)
                        .setClassLoader(EngineApi.class.getClassLoader())
                        .configureGson(Main::configureGson)
                        .setInput(clientIn)
                        .setOutput(toServer)
                        .create();
        engine = clientLauncher.getRemoteProxy();
        toEngine = clientLauncher.getRemoteEndpoint();
        serverListening = serverLauncher.startListening();
        clientListening = clientLauncher.startListening();
    }

    /**
     * Asks the engine to cancel request {@code id} (they count from 1), whose future is left to the
     * engine's answer: {@code future.cancel()} would mark it cancelled whatever the engine did.
     */
    void cancel(int id) {
        var params = new CancelParams();
        params.setId(String.valueOf(id));
        toEngine.notify("$/cancelRequest", params);
    }

    @Override
    public void close() throws IOException {
        toServer.close();
        toClient.close();
        serverListening.cancel(true);
        clientListening.cancel(true);
        workers.shutdownNow();
    }
}
