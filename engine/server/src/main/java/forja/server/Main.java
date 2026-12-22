package forja.server;

import com.google.gson.GsonBuilder;
import forja.adapter.JadxProject;
import forja.protocol.CodeAnnotation;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.eclipse.lsp4j.jsonrpc.Launcher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Engine entry point: JSON-RPC 2.0 over stdin/stdout (ADR-0001). */
public final class Main {
    private Main() {}

    public static void main(String[] args) throws Exception {
        // The real stdout is reserved for JSON-RPC frames. Anything printed to System.out
        // (ours or a library's) goes to stderr instead, so it can never corrupt the channel.
        OutputStream rpcOut = new FileOutputStream(FileDescriptor.out);
        System.setOut(System.err);
        Logger log = LoggerFactory.getLogger(Main.class);

        var lifecycle = new Lifecycle();
        var tasks = new Tasks(lifecycle, newWorkerPool());
        var server = new EngineServer(lifecycle, tasks, System::exit);
        var projects = new ProjectService(tasks, JadxProject.Options.defaults());
        var launcher =
                launcher(
                        List.of(server, projects, new TextService(tasks)),
                        new FileInputStream(FileDescriptor.in),
                        rpcOut);
        server.connect(launcher.getRemoteProxy());

        log.info("Engine {} listening on stdio", EngineServer.engineInfo().version());
        launcher.startListening().get(); // returns when stdin is closed
        log.info("stdin closed; exiting");
        System.exit(lifecycle.exitCode());
    }

    /** Wire formats that differ from Gson's defaults; the test client uses them too. */
    static void configureGson(GsonBuilder gson) {
        gson.registerTypeAdapter(CodeAnnotation.class, new CodeAnnotationAdapter());
        // Not embedded in HTML: "->" in every member id need not travel as "-\u003e".
        gson.disableHtmlEscaping();
    }

    /** Builds the JSON-RPC endpoint for the given services. Shared with the tests. */
    static Launcher<ForjaClient> launcher(List<Object> services, InputStream in, OutputStream out) {
        return new Launcher.Builder<ForjaClient>()
                .setLocalServices(services)
                .setRemoteInterface(ForjaClient.class)
                .setClassLoader(Main.class.getClassLoader())
                .configureGson(Main::configureGson)
                .setInput(in)
                .setOutput(out)
                .create();
    }

    /** Worker pool for requests: one thread per core but one, at least two. */
    static ExecutorService newWorkerPool() {
        int size = Math.max(2, Runtime.getRuntime().availableProcessors() - 1);
        var counter = new AtomicInteger();
        return Executors.newFixedThreadPool(
                size,
                r -> {
                    var t = new Thread(r, "forja-worker-" + counter.incrementAndGet());
                    t.setDaemon(true);
                    return t;
                });
    }
}
