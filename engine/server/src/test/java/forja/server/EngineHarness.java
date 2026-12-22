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

/** An in-process engine connected to a test client through pipes, with no subprocess. */
final class EngineHarness implements AutoCloseable {

    final Lifecycle lifecycle = new Lifecycle();
    final BlockingQueue<ProgressParams> progress = new LinkedBlockingQueue<>();
    final BlockingQueue<Integer> exitCodes = new LinkedBlockingQueue<>();
    final EngineApi engine;

    private final ExecutorService workers = Main.newWorkerPool();
    private final Future<Void> serverListening;
    private final Future<Void> clientListening;
    private final PipedOutputStream toServer;
    private final PipedOutputStream toClient;

    EngineHarness() throws IOException {
        this(null);
    }

    /** With {@code decompilers} for {@code class/code}, or the engine's own if {@code null}. */
    EngineHarness(Executor decompilers) throws IOException {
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
                                decompilers == null
                                        ? new ProjectService(tasks, JadxProject.Options.defaults())
                                        : new ProjectService(
                                                tasks, JadxProject.Options.defaults(), decompilers),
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
        serverListening = serverLauncher.startListening();
        clientListening = clientLauncher.startListening();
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
