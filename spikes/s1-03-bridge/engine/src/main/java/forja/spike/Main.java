// SPIKE S1-03: código desechable para medir el puente stdio. No es código de producto.
package forja.spike;

import jadx.api.JadxArgs;
import jadx.api.JadxDecompiler;
import jadx.api.JavaClass;
import jadx.api.ICodeInfo;
import org.eclipse.lsp4j.jsonrpc.Launcher;
import org.eclipse.lsp4j.jsonrpc.services.JsonNotification;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;

import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class Main {

    public interface Client {
        @JsonNotification("$/log")
        void log(String message);
    }

    public static final class OpenParams { public String path; public int threads; public boolean skipResources; }
    public static final class NameParams { public String name; }
    public static final class SizeParams { public int size; }

    public static final class Engine {
        private final ExecutorService worker = Executors.newSingleThreadExecutor();
        private JadxDecompiler decompiler;
        private final Map<String, JavaClass> byName = new HashMap<>();

        @JsonRequest("initialize")
        public CompletableFuture<Map<String, Object>> initialize() {
            Map<String, Object> r = new HashMap<>();
            r.put("protocolVersion", "0.0-spike");
            r.put("jvmUptimeMs", ManagementFactory.getRuntimeMXBean().getUptime());
            r.put("javaVersion", Runtime.version().toString());
            r.put("jadxVersion", JadxDecompiler.getVersion());
            return CompletableFuture.completedFuture(r);
        }

        @JsonRequest("ping")
        public CompletableFuture<String> ping() {
            return CompletableFuture.completedFuture("pong");
        }

        @JsonRequest("echo")
        public CompletableFuture<String> echo(SizeParams p) {
            return CompletableFuture.completedFuture("x".repeat(p.size));
        }

        @JsonRequest("open")
        public CompletableFuture<Map<String, Object>> open(OpenParams p) {
            return CompletableFuture.supplyAsync(() -> doOpen(p.path, p.threads, p.skipResources), worker);
        }

        @JsonRequest("classCode")
        public CompletableFuture<Map<String, Object>> classCode(NameParams p) {
            return CompletableFuture.supplyAsync(() -> doClassCode(p.name), worker);
        }

        Map<String, Object> doOpen(String path, int threads, boolean skipResources) {
            if (decompiler != null) {
                decompiler.close();
                byName.clear();
            }
            JadxArgs args = new JadxArgs();
            args.setInputFile(new File(path));
            args.setSkipResources(skipResources);
            args.setThreadsCount(threads > 0 ? threads : Math.max(1, Runtime.getRuntime().availableProcessors() - 1));
            long t0 = System.nanoTime();
            decompiler = new JadxDecompiler(args);
            decompiler.load();
            long loadMs = (System.nanoTime() - t0) / 1_000_000;
            List<JavaClass> classes = decompiler.getClasses();
            long t1 = System.nanoTime();
            List<JavaClass> withInners = decompiler.getClassesWithInners();
            long listMs = (System.nanoTime() - t1) / 1_000_000;
            for (JavaClass c : classes) byName.put(c.getFullName(), c);
            // Muestra aleatoria (semilla fija) de 30 clases de la app, sin librerías habituales.
            List<String> candidates = new ArrayList<>();
            for (JavaClass c : classes) {
                String n = c.getFullName();
                if (n.startsWith("androidx.") || n.startsWith("kotlin") || n.startsWith("com.google.") || n.startsWith("android.")
                        || n.startsWith("okhttp3.") || n.startsWith("io.reactivex.") || n.startsWith("org.jetbrains.")) continue;
                candidates.add(n);
            }
            java.util.Collections.shuffle(candidates, new java.util.Random(42));
            List<String> sample = new ArrayList<>(candidates.subList(0, Math.min(30, candidates.size())));
            System.gc();
            Runtime rt = Runtime.getRuntime();
            Map<String, Object> r = new HashMap<>();
            r.put("loadMs", loadMs);
            r.put("listMs", listMs);
            r.put("classes", classes.size());
            r.put("classesWithInners", withInners.size());
            r.put("resources", decompiler.getResources().size());
            r.put("heapUsedMb", (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024));
            r.put("heapMaxMb", rt.maxMemory() / (1024 * 1024));
            r.put("sample", sample);
            return r;
        }

        Map<String, Object> doClassCode(String name) {
            JavaClass cls = byName.get(name);
            if (cls == null) throw new IllegalArgumentException("Unknown class: " + name);
            long t0 = System.nanoTime();
            ICodeInfo info = cls.getCodeInfo();
            String code = info.getCodeStr();
            int annotations = info.getCodeMetadata().getAsMap().size();
            long ms = (System.nanoTime() - t0) / 1_000_000;
            Map<String, Object> r = new HashMap<>();
            r.put("ms", ms);
            r.put("length", code.length());
            r.put("annotations", annotations);
            r.put("code", code);
            return r;
        }
    }

    public static void main(String[] args) throws Exception {
        // El canal JSON-RPC es el stdout real; cualquier otra escritura va a stderr.
        OutputStream rpcOut = new FileOutputStream(FileDescriptor.out);
        System.setOut(System.err);

        Engine engine = new Engine();
        if (args.length == 2 && args[0].equals("--train")) {
            // Entrenamiento para la caché AOT: abre un APK, decompila unas clases y sale.
            Map<String, Object> r = engine.doOpen(args[1], 0, false);
            @SuppressWarnings("unchecked") List<String> sample = (List<String>) r.get("sample");
            for (String n : sample) engine.doClassCode(n);
            System.err.println("train done: " + r.get("classes") + " classes");
            System.exit(0);
        }
        Launcher<Client> launcher = Launcher.createLauncher(engine, Client.class, new FileInputStream(FileDescriptor.in), rpcOut);
        launcher.startListening().get(); // termina cuando se cierra stdin
        System.exit(0);
    }
}
