package forja.adapter;

import jadx.api.JadxArgs;
import jadx.api.JadxDecompiler;
import jadx.api.usage.IUsageInfoCache;
import jadx.api.usage.IUsageInfoData;
import jadx.api.usage.impl.EmptyUsageInfoCache;
import jadx.core.dex.nodes.RootNode;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.jetbrains.annotations.Nullable;

/**
 * RNF-02: what Forja's opening costs over jadx's own load. Not a test: {@code ./gradlew
 * :jadx-adapter:loadBench -Papk=<file>} (docs/rendimiento.md).
 *
 * <p>A is {@link JadxDecompiler#load()} with the arguments of {@link JadxProject#open} and none of
 * Forja's passes; B is {@link JadxProject#open}. Each measurement has a JVM of its own, in the
 * order A B B A A B, so that a machine getting slower or faster weighs the same on both.
 */
public final class LoadBench {

    private static final String ORDER = "ABBAAB";
    private static final String RESULT = "RESULT ";

    private LoadBench() {}

    public static void main(String[] args) throws Exception {
        if (args.length == 2) {
            var apk = Path.of(args[1]);
            if (args[0].equals("A")) {
                jadxAlone(apk);
            } else {
                forja(apk);
            }
            return;
        }
        if (args.length != 1 || !Files.isRegularFile(Path.of(args[0]))) {
            throw new IllegalArgumentException("Usage: LoadBench <apk>");
        }
        runAll(Path.of(args[0]));
    }

    private static void runAll(Path apk) throws IOException, InterruptedException {
        var a = new ArrayList<Long>();
        var b = new ArrayList<Long>();
        var classes = new ArrayList<String>();
        out("LoadBench " + apk.getFileName() + ", jadx " + JadxProject.jadxVersion());
        out("load average before: " + load());
        for (char mode : ORDER.toCharArray()) {
            var line = child(String.valueOf(mode), apk);
            out(mode + " " + line);
            (mode == 'A' ? a : b).add(Long.parseLong(value(line, "ms")));
            classes.add(value(line, "classes"));
        }
        out("load average after: " + load());
        out(
                String.format(
                        Locale.ROOT,
                        "median A %d ms, median B %d ms, B/A %.3f (passes at <= 1.10)",
                        median(a),
                        median(b),
                        (double) median(b) / median(a)));
        if (classes.stream().distinct().count() != 1) {
            throw new IllegalStateException("VOID: A and B see different classes: " + classes);
        }
    }

    /** One measurement in a new JVM, and its result line. */
    private static String child(String mode, Path apk) throws IOException, InterruptedException {
        var process =
                new ProcessBuilder(
                                Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                                "-Xmx4g",
                                "-cp",
                                System.getProperty("java.class.path"),
                                LoadBench.class.getName(),
                                mode,
                                apk.toString())
                        .redirectError(ProcessBuilder.Redirect.DISCARD)
                        .start();
        String result = null;
        try (var lines =
                new BufferedReader(
                        new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
            for (var line = lines.readLine(); line != null; line = lines.readLine()) {
                if (line.startsWith(RESULT)) result = line.substring(RESULT.length());
            }
        }
        if (process.waitFor() != 0 || result == null) {
            throw new IllegalStateException(
                    "Measurement " + mode + " failed: exit " + process.exitValue());
        }
        return result;
    }

    private static void jadxAlone(Path apk) {
        var options = JadxProject.Options.defaults();
        var args = new JadxArgs();
        args.setInputFiles(List.of(apk.toFile()));
        args.setThreadsCount(options.threads());
        args.setCodeCache(new LruCodeCache(options.codeCacheBudget()));
        args.setShowInconsistentCode(true);
        args.setRenamePrintable(false);
        var usage = new TimedUsage(new EmptyUsageInfoCache());
        args.setUsageInfoCache(usage);
        try (var jadx = new JadxDecompiler(args)) {
            var start = System.nanoTime();
            jadx.load();
            var ms = since(start);
            out(
                    RESULT
                            + "ms="
                            + ms
                            + " usageMs="
                            + usage.millis
                            + " classes="
                            + jadx.getClasses().size());
        }
    }

    private static void forja(Path apk) throws InputException, InterruptedException {
        var start = System.nanoTime();
        try (var project =
                JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE)) {
            var ms = since(start);
            var memory = ManagementFactory.getMemoryMXBean();
            for (int i = 0; i < 3; i++) {
                System.gc();
                Thread.sleep(200);
            }
            out(
                    RESULT
                            + "ms="
                            + ms
                            + " heapMb="
                            + String.format(
                                    Locale.ROOT,
                                    "%.1f",
                                    memory.getHeapMemoryUsage().getUsed() / 1048576.0)
                            + " classes="
                            + project.classCount());
        }
    }

    /** A usage cache that times jadx's pass: it asks for the data, computes it and gives it. */
    private static final class TimedUsage implements IUsageInfoCache {
        private final IUsageInfoCache own;
        private long start;
        long millis = -1;

        TimedUsage(IUsageInfoCache own) {
            this.own = own;
        }

        @Override
        public @Nullable IUsageInfoData get(RootNode root) {
            start = System.nanoTime();
            return own.get(root);
        }

        @Override
        public void set(RootNode root, IUsageInfoData data) {
            millis = since(start);
            own.set(root, data);
        }

        @Override
        public void close() throws IOException {
            own.close();
        }
    }

    private static long since(long start) {
        return (System.nanoTime() - start) / 1_000_000;
    }

    private static String value(String line, String key) {
        for (var part : line.split(" ")) {
            if (part.startsWith(key + "=")) return part.substring(key.length() + 1);
        }
        throw new IllegalStateException("No " + key + " in: " + line);
    }

    private static long median(List<Long> values) {
        var sorted = values.stream().sorted().toList();
        return sorted.get(sorted.size() / 2);
    }

    private static String load() {
        try {
            return Files.readString(Path.of("/proc/loadavg")).trim();
        } catch (IOException e) {
            return "unknown";
        }
    }

    @SuppressWarnings("SystemOut") // The report of a command.
    private static void out(String line) {
        System.out.println(line);
    }
}
