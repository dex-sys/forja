package forja.adapter;

import forja.protocol.LeftOutCode;
import jadx.api.plugins.JadxPlugin;
import jadx.api.plugins.JadxPluginContext;
import jadx.api.plugins.JadxPluginInfo;
import jadx.api.plugins.data.IJadxPlugins;
import jadx.api.plugins.data.JadxPluginRuntimeData;
import jadx.api.plugins.input.ICodeLoader;
import jadx.api.plugins.input.data.IClassData;
import jadx.api.plugins.loader.JadxBasePluginLoader;
import jadx.api.plugins.loader.JadxPluginLoader;
import jadx.api.plugins.utils.CommonFileUtils;
import jadx.plugins.input.dex.DexInputPlugin;
import jadx.plugins.input.dex.sections.SectionReader;
import jadx.plugins.input.dex.utils.DexCheckSum;
import jadx.plugins.input.dex.utils.SmaliUtils;
import jadx.plugins.input.java.JavaClassReader;
import jadx.plugins.input.java.JavaInputLoader;
import jadx.plugins.input.java.JavaInputPlugin;
import jadx.plugins.input.java.JavaLoadResult;
import jadx.zip.IZipEntry;
import jadx.zip.ZipReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.CodeSource;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Finds the code of an APK in place of jadx's two plugins (#240), which take whatever the file
 * says: they read all of each entry into memory to see if it is code, keep it with no limit, and go
 * into a ZIP inside another without end. This one reads the first bytes, keeps up to a part of the
 * memory, goes one ZIP down (the {@code classes.jar} of an AAR) and looks at each DEX before.
 */
final class CodeInput implements JadxPlugin {
    private static final Logger log = LoggerFactory.getLogger(CodeInput.class);

    /** An AAR has JARs inside; nothing that Forja opens has more. */
    private static final int MAX_DEPTH = 1;

    /** Of the code: a part of the memory of the engine. */
    private static final int PART = 3;

    private static final Exception NO_ROOM = new IOException("it does not fit in the memory");

    /** Of what is left out: enough to say which they are, however many and long. */
    private static final int MAX_NAMES = 5;

    private static final int MAX_NAME = 100;

    /** Of the ZIPs inside, which are copied to the disk one at a time. */
    private static final long MAX_INNER = 1_000_000_000;

    /** Up to this size an entry is read whole to look at it. */
    private static final int SMALL = 32_768;

    private final long limit;
    private final List<File> inputs;
    private final LoadProgress progress;
    private long code;
    private long inner;
    private boolean tooMuch;

    /** jadx asks about each entry of a ZIP more than once. */
    private final Set<String> leftOut = Collections.synchronizedSet(new LinkedHashSet<>());

    CodeInput(long memory, List<File> inputs, LoadProgress progress) {
        this.inputs = inputs;
        this.progress = progress;
        // Forja's own come first in the classpath, by the names of the JARs (ADR-0005).
        for (Class<?> ours : List.of(SectionReader.class, SmaliUtils.class)) {
            if (!Objects.equals(from(ours), from(CodeInput.class))) {
                throw new IllegalStateException(ours + " is jadx's, not the one Forja changed");
            }
        }
        this.limit = memory / PART;
    }

    private static CodeSource from(Class<?> c) {
        return c.getProtectionDomain().getCodeSource();
    }

    /** jadx's plugins, with this one in place of those that read code from an APK. */
    JadxPluginLoader inPlaceOfTheirs() {
        return new JadxBasePluginLoader() {
            @Override
            public List<JadxPlugin> load() {
                var plugins = new ArrayList<JadxPlugin>();
                for (JadxPlugin p : super.load()) {
                    if (!(p instanceof DexInputPlugin || p instanceof JavaInputPlugin)) {
                        plugins.add(new Asking(p));
                    }
                }
                plugins.add(CodeInput.this);
                return plugins;
            }
        };
    }

    /** The code of the app itself did not fit. */
    boolean tooMuch() {
        return tooMuch;
    }

    /** Null if there is none. */
    @Nullable
    LeftOutCode leftOut() {
        if (leftOut.isEmpty()) return null;
        var names = new ArrayList<String>();
        synchronized (leftOut) {
            for (String name : leftOut) {
                if (names.size() == MAX_NAMES) break;
                names.add(name.length() > MAX_NAME ? name.substring(0, MAX_NAME) + "…" : name);
            }
        }
        return new LeftOutCode(leftOut.size(), names);
    }

    private void leaveOut(String name, Exception why) {
        log.error("Left out {}: {}", name, String.valueOf(why.getMessage()));
        leftOut.add(name);
    }

    /** The rules of the ZIP did not let this entry be read. */
    void refused(IZipEntry entry) {
        // Not those of a ZIP inside, whose DEX files are not the app's.
        if (entry.getName().endsWith(".dex") && inputs.contains(entry.getZipFile())) {
            leftOut.add(entry.getName());
        }
    }

    @Override
    public JadxPluginInfo getPluginInfo() {
        return new JadxPluginInfo(
                "dex-input", "Forja's input", "Loads .dex, .apk, .class and .jar");
    }

    @Override
    public void init(JadxPluginContext context) {
        context.addCodeInput(files ->
                new Reading(context.getZipReader(), context.files().getPluginTempDir()).all(files));
    }

    private final class Reading {
        private final ZipReader zips;
        private final Path temp;
        private final DexInputPlugin dexInput = new DexInputPlugin();
        private final JavaInputLoader javaInput;
        private final List<ICodeLoader> dexes = new ArrayList<>();
        private final List<JavaClassReader> classes = new ArrayList<>();
        private boolean classLeft;

        /** Classes there are, in all. */
        private long count;

        /** The DEX files that Android runs; any other is only a file to it. */
        private Set<String> own = Set.of();

        Reading(ZipReader zips, Path temp) {
            this.zips = zips;
            this.temp = temp;
            this.javaInput = new JavaInputLoader(zips, temp);
        }

        ICodeLoader all(List<Path> files) {
            for (Path file : files) {
                try {
                    file(file);
                } catch (IOException | RuntimeException e) {
                    log.error("Cannot read {}", file.getFileName(), e);
                }
            }
            // Without a DEX the classes are the code; in an APK they are only files.
            if (classLeft && dexes.isEmpty()) tooMuch = true;
            var found = new ArrayList<>(dexes);
            if (!classes.isEmpty()) found.add(new JavaLoadResult(classes));
            return new Found(found, count, progress);
        }

        private void file(Path path) throws IOException {
            String name = path.getFileName().toString();
            Kind kind;
            try (InputStream in = Files.newInputStream(path)) {
                kind = Kind.of(in.readNBytes(4), name);
            }
            switch (kind) {
                case DEX, CLASS -> {
                    if (Files.size(path) > limit) {
                        tooMuch = true;
                        return;
                    }
                    byte[] content = Files.readAllBytes(path);
                    // jadx says in the code where a DEX that was opened alone is.
                    if (kind == Kind.DEX) dex(path.toFile().getAbsolutePath(), name, content);
                    else clazz(name, content);
                }
                case ZIP -> zip(path.toFile(), name, 0);
                case OTHER -> {}
            }
        }

        private void zip(File file, String name, int depth) throws IOException {
            try (var zip = zips.open(file)) {
                var entries = new ArrayList<>(zip.getEntries());
                if (depth == 0) {
                    own = ownOf(entries);
                    // First, wherever they are: the rest is what has to do without room.
                    entries.sort(Comparator.comparing(e -> !own.contains(e.getName())));
                }
                for (IZipEntry entry : entries) {
                    if (entry.isDirectory()) continue;
                    try {
                        entry(entry, name, depth);
                    } catch (IOException | RuntimeException e) {
                        if (depth == 0 && entry.getName().endsWith(".dex")) {
                            leaveOut(entry.getName(), e);
                        } else {
                            log.error("Cannot read {}", entry, e);
                        }
                    }
                }
            }
        }

        /** As Android: `classes.dex`, `classes2.dex` and so on, until one is missing. */
        private static Set<String> ownOf(List<IZipEntry> entries) {
            var names = new HashSet<String>();
            for (IZipEntry entry : entries) names.add(entry.getName());
            var found = new HashSet<String>();
            String next = "classes.dex";
            while (names.contains(next)) {
                found.add(next);
                next = "classes" + (found.size() + 1) + ".dex";
            }
            return found;
        }

        private void entry(IZipEntry entry, String parent, int depth) throws IOException {
            String name = entry.getName();
            Kind kind = Kind.of(start(entry), name);
            switch (kind) {
                case DEX -> {
                    // Only those of the APK itself, as jadx: another APK inside is not its code.
                    if (depth > 0) return;
                    if (entry.getUncompressedSize() > limit) noRoom(name);
                    else dex(name, name, entry.getBytes());
                }
                case CLASS -> {
                    if (name.startsWith("META-INF/versions/")) return;
                    if (code + entry.getUncompressedSize() > limit) {
                        classLeft = true;
                        leaveOut(name, NO_ROOM);
                        return;
                    }
                    clazz(parent + ":" + name, entry.getBytes());
                }
                case ZIP -> {
                    if (name.startsWith("META-INF/versions/")) return;
                    if (depth >= MAX_DEPTH) {
                        log.warn("Not looked into: {}", entry);
                        return;
                    }
                    if (inner + entry.getUncompressedSize() > MAX_INNER) {
                        leaveOut(name, NO_ROOM);
                        return;
                    }
                    inner += entry.getUncompressedSize();
                    Path copy = Files.createTempFile(temp, "temp", ".zip");
                    try {
                        try (InputStream in = entry.getInputStream();
                                var out = Files.newOutputStream(copy)) {
                            in.transferTo(out);
                        }
                        zip(copy.toFile(), parent + ":" + name, depth + 1);
                    } finally {
                        Files.deleteIfExists(copy);
                    }
                }
                case OTHER -> {}
            }
        }

        private void dex(String name, String called, byte[] content) {
            try {
                for (int start : DexCheck.starts(content)) DexCheckSum.verify(name, content, start);
                DexCheck.check(content);
                if (code + content.length > limit) {
                    noRoom(called);
                    return;
                }
                // Only what is good counts: files that only look like code do not stop the opening.
                dexes.add(dexInput.loadDex(content, name));
                code += content.length;
                count += DexCheck.classes(content);
            } catch (DexCheck.BadDexException | RuntimeException e) {
                leaveOut(called, e);
            }
        }

        private void clazz(String name, byte[] content) {
            classes.add(javaInput.loadClass(content, name));
            code += content.length;
            count++;
        }

        private void noRoom(String name) {
            if (own.contains(name)) tooMuch = true;
            else leaveOut(name, NO_ROOM);
        }

        /**
         * A stream of jadx's keeps memory out of Java's until it is collected: not one for each.
         */
        private static byte[] start(IZipEntry entry) throws IOException {
            if (entry.getUncompressedSize() <= SMALL) {
                byte[] all = entry.getBytes();
                return Arrays.copyOf(all, Math.min(all.length, 4));
            }
            try (InputStream in = entry.getInputStream()) {
                return in.readNBytes(4);
            }
        }
    }

    /**
     * Another plugin, as the one of smali that the tests have: what it asks of jadx's plugin of DEX
     * is to read those that it makes, so it has one, that finds nothing by itself.
     */
    private record Asking(JadxPlugin plugin) implements JadxPlugin {
        @Override
        public JadxPluginInfo getPluginInfo() {
            return plugin.getPluginInfo();
        }

        @Override
        public void init(JadxPluginContext context) {
            plugin.init(
                    (JadxPluginContext)
                            Proxy.newProxyInstance(
                                    CodeInput.class.getClassLoader(),
                                    new Class<?>[] {JadxPluginContext.class},
                                    (proxy, method, args) -> {
                                        Object got = call(context, method, args);
                                        return got instanceof IJadxPlugins all
                                                ? new WithDex(all)
                                                : got;
                                    }));
        }

        @Override
        public void unload() {
            plugin.unload();
        }

        private static Object call(Object on, Method method, Object[] args) throws Throwable {
            try {
                return method.invoke(on, args);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            }
        }
    }

    private record WithDex(IJadxPlugins all) implements IJadxPlugins {
        @Override
        public JadxPluginRuntimeData getById(String id) {
            return all.getById(id);
        }

        @Override
        public JadxPluginRuntimeData getProviding(String id) {
            return all.getProviding(id);
        }

        @Override
        public <P extends JadxPlugin> P getInstance(Class<P> type) {
            return type == DexInputPlugin.class
                    ? type.cast(new DexInputPlugin())
                    : all.getInstance(type);
        }
    }

    private enum Kind {
        DEX,
        CLASS,
        ZIP,
        OTHER;

        /** By what it is, or by its name when it does not say: one that was tampered with. */
        static Kind of(byte[] start, String name) {
            if (starts(start, 'd', 'e', 'x', '\n')) return DEX;
            if (starts(start, 0xca, 0xfe, 0xba, 0xbe)) return CLASS;
            if (starts(start, 'P', 'K', 3, 4)) return ZIP;
            if (name.endsWith(".dex")) return DEX;
            if (name.endsWith(".class")) return CLASS;
            return CommonFileUtils.isZipFileExt(name) ? ZIP : OTHER;
        }

        private static boolean starts(byte[] start, int... with) {
            if (start.length < with.length) return false;
            for (int i = 0; i < with.length; i++) {
                if ((start[i] & 0xff) != with[i]) return false;
            }
            return true;
        }
    }

    /** All of them, in order: of a class that is there twice, jadx keeps the first. */
    private record Found(List<ICodeLoader> loaders, long count, LoadProgress progress)
            implements ICodeLoader {
        @Override
        public void visitClasses(Consumer<IClassData> consumer) {
            var read = new AtomicLong();
            Consumer<IClassData> counted =
                    cls -> {
                        consumer.accept(cls);
                        progress.classRead(read.incrementAndGet(), count);
                    };
            for (ICodeLoader loader : loaders) loader.visitClasses(counted);
        }

        @Override
        public boolean isEmpty() {
            return loaders.isEmpty();
        }

        @Override
        public void close() throws IOException {
            for (ICodeLoader loader : loaders) loader.close();
        }
    }
}
