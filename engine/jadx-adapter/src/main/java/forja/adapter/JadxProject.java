package forja.adapter;

import forja.protocol.ApkSummaryResult;
import forja.protocol.ClassCallsResult;
import forja.protocol.ClassCodeResult;
import forja.protocol.HermesContentResult;
import forja.protocol.JadxOptions;
import forja.protocol.LeftOutCode;
import forja.protocol.MethodCallsResult;
import forja.protocol.MethodCfgResult;
import forja.protocol.MethodSignatureResult;
import forja.protocol.NodeDescription;
import forja.protocol.NodeIds;
import forja.protocol.NodeRenameResult;
import forja.protocol.NoteAnchor;
import forja.protocol.NotePlace;
import forja.protocol.OpenPhase;
import forja.protocol.ReactNative;
import forja.protocol.RenameEntry;
import forja.protocol.RenameRefusal;
import forja.protocol.RenamesCheckResult;
import forja.protocol.RenamesSetResult;
import forja.protocol.ResourceContentResult;
import forja.protocol.ResourceStringsResult;
import forja.protocol.SearchTextResult;
import forja.protocol.SymbolSearchResult;
import forja.protocol.TracePlaceResult;
import forja.protocol.TracePoint;
import forja.protocol.TraceResult;
import forja.protocol.TreeFilterResult;
import forja.protocol.TreeNode;
import forja.protocol.UsagesInResult;
import forja.protocol.UsagesResult;
import jadx.api.CommentsLevel;
import jadx.api.ICodeInfo;
import jadx.api.JadxArgs;
import jadx.api.JadxDecompiler;
import jadx.api.JavaClass;
import jadx.api.args.GeneratedRenamesMappingFileMode;
import jadx.api.security.JadxSecurityFlag;
import jadx.api.security.impl.JadxSecurity;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.ProcessState;
import jadx.plugins.input.dex.utils.SmaliUtils;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * An APK (or DEX, JAR, AAR) loaded in jadx. Classes are decompiled lazily, when {@link #classCode}
 * asks for them, and kept in an LRU cache.
 *
 * <p>Thread-safe: jadx decompiles each class under its own lock, and names only change (S3-01) with
 * nothing decompiling.
 */
public final class JadxProject implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(JadxProject.class);

    /**
     * @param threads jadx worker threads
     * @param codeCacheBudget size of the decompiled code cache, in chars of code (see {@link
     *     LruCodeCache})
     * @param sweepEvery classes decompiled before a search frees what jadx keeps of them (see
     *     {@link DecompileGate})
     * @param jadx what the user chose of jadx (S3-07)
     * @param onDisk where the code searched is kept between sessions (S3-08); null for nowhere
     */
    public record Options(
            int threads,
            long codeCacheBudget,
            int sweepEvery,
            JadxOptions jadx,
            @Nullable OnDisk onDisk) {
        public Options(int threads, long codeCacheBudget, int sweepEvery) {
            this(threads, codeCacheBudget, sweepEvery, JadxOptions.DEFAULTS, null);
        }

        public Options(int threads, long codeCacheBudget) {
            this(threads, codeCacheBudget, DecompileGate.DEFAULT_SWEEP_EVERY);
        }

        public static Options defaults() {
            int cores = Runtime.getRuntime().availableProcessors();
            return new Options(Math.max(1, cores - 1), 16_000_000L);
        }

        public Options with(JadxOptions jadx) {
            return new Options(threads, codeCacheBudget, sweepEvery, jadx, onDisk);
        }

        public Options with(@Nullable OnDisk onDisk) {
            return new Options(threads, codeCacheBudget, sweepEvery, jadx, onDisk);
        }
    }

    /**
     * @param folder Forja's cache folder, with one inside for each APK
     * @param sha256 of the inputs, in hexadecimal
     */
    public record OnDisk(Path folder, String sha256) {
        public OnDisk {
            if (!sha256.matches("[0-9a-f]{64}")) throw new IllegalArgumentException("sha256");
        }
    }

    private final JadxDecompiler jadx;
    private final LruCodeCache cache;
    private final PackageTree tree;
    private final ResourceTree resources;
    private final DecompileGate gate;
    private final StringsTable strings;
    private final ProjectSearch search;

    /** See {@link #methodCalls}. */
    public static final int MAX_SHOWN_CALLS = Calls.MAX_SHOWN;

    public static final int MAX_MORE_CALLS = Calls.MAX_MORE;

    private static final Duration COUNTING = Duration.ofMillis(250);

    private final @Nullable LeftOutCode leftOut;
    private final Traces traces;
    private final Renames renames;
    private final UseLists uses;
    private final LoadMarks marks;
    private final DecompileProgress progress;
    private final ReentrantLock renaming = new ReentrantLock(); // one rename at a time
    private final Flows flows;
    private final Map<ClassNode, ClassNode> hidden; // as they are when it opens; see hidden()
    private volatile SymbolIndex symbols; // built once, under symbolsBuild; see symbols()
    private final ReentrantLock symbolsBuild = new ReentrantLock();
    private final AtomicBoolean closed = new AtomicBoolean();

    private JadxProject(
            JadxDecompiler jadx,
            LruCodeCache cache,
            UserNames names,
            List<Path> inputs,
            Options options,
            @Nullable LeftOutCode leftOut) {
        this.jadx = jadx;
        this.leftOut = leftOut;
        this.cache = cache;
        this.tree =
                new PackageTree(jadx.getClasses().stream().map(JavaClass::getClassNode).toList());
        this.resources = new ResourceTree(jadx, this::manifestNames);
        this.strings = new StringsTable(jadx, resources, tree);
        this.gate = new DecompileGate(options.sweepEvery(), this::unloadProcessed);
        this.marks = new LoadMarks(jadx.getRoot());
        this.progress = new DecompileProgress(jadx.getRoot().getProcessClasses().getPasses());
        this.search =
                new ProjectSearch(
                        tree,
                        resources,
                        cache,
                        gate,
                        marks,
                        this::searchedHermes,
                        textStore(inputs, options));
        this.hidden = hidden(tree);
        this.uses = new UseLists(jadx.getRoot());
        this.renames = new Renames(jadx.getRoot(), tree, uses, names, this::listed);
        this.traces = new Traces(jadx.getRoot(), uses, this::codeInfo, this::smali, this::listed);
        this.flows = new Flows(this::codeInfo, this::smali);
    }

    /**
     * Loads {@code inputs}. jadx cannot interrupt its loading phase: a cancellation is noticed when
     * the phase ends (to stop at once, the app restarts the engine; spike S1-03).
     *
     * @throws InputException if the inputs cannot be opened; the message is readable
     * @throws CancellationException if {@code listener} reports a cancellation
     */
    public static JadxProject open(List<Path> inputs, Options options, OpenListener listener)
            throws InputException {
        for (Path input : inputs) {
            if (!Files.isRegularFile(input)) {
                throw new InputException("File not found: " + input.getFileName());
            }
            if (!Files.isReadable(input)) {
                throw new InputException("Cannot read " + input.getFileName() + ": access denied.");
            }
        }
        var cache = new LruCodeCache(options.codeCacheBudget());
        var args = new JadxArgs();
        args.setInputFiles(inputs.stream().map(Path::toFile).toList());
        args.setThreadsCount(options.threads());
        args.setCodeCache(cache);
        args.setShowInconsistentCode(options.jadx().showInconsistentCode());
        args.setCommentsLevel(
                CommentsLevel.valueOf(options.jadx().commentsLevel().toUpperCase(Locale.ROOT)));
        // jadx would take names from a .jobf file beside the APK, as little to be trusted as it.
        args.setGeneratedRenamesMappingFileMode(GeneratedRenamesMappingFileMode.IGNORE);
        if (options.jadx().deobfuscation()) Deobfuscation.turnOn(args);
        // Which non-ASCII names are renamed is Forja's choice (S2-21), not jadx's: see the pass.
        args.setRenamePrintable(false);
        // jadx would keep its usage graph once copied into the nodes, and reads it again only on a
        // deep reload, which Forja never asks for (seen in the 1.5.6 bytecode).
        var progress = new LoadProgress(listener);
        args.setUsageInfoCache(progress.new Uses());
        // See each: what a file says of itself is not to be trusted (#240).
        var code = new CodeInput(Runtime.getRuntime().maxMemory(), args.getInputFiles(), progress);
        args.setSecurity(new JadxSecurity(JadxSecurityFlag.all(), new ZipLimits(code::refused)));
        args.setPluginLoader(code.inPlaceOfTheirs());
        ResourceDecoder.install(args);
        var jadx = new JadxDecompiler(args);
        ResourceDecoder.limitLoading(jadx);
        jadx.addCustomPass(new OddNamesPass());
        var names = new UserNames();
        jadx.addCustomPass(new UserNamesPass(names));
        progress.marks().forEach(jadx::addCustomPass);
        try {
            listener.checkCancelled();
            listener.phase(OpenPhase.LOADING);
            jadx.load();
            progress.loaded();
            if (code.tooMuch()) {
                throw new InputException(
                        nameOf(inputs)
                                + " has more code than fits in the engine's memory. You can give it"
                                + " more in Settings.");
            }
            listener.checkCancelled();
            listener.phase(OpenPhase.INDEXING);
            var project = new JadxProject(jadx, cache, names, inputs, options, code.leftOut());
            if (project.classCount() == 0 && !hasResources(jadx, inputs)) {
                project.close();
                throw new InputException(
                        nameOf(inputs)
                                + " has no classes or resources: it is not an APK, DEX, JAR or"
                                + " AAR file, or it is damaged.");
            }
            try {
                listener.checkCancelled();
            } catch (CancellationException e) {
                project.close();
                throw e;
            }
            return project;
        } catch (InputException | CancellationException e) {
            jadx.close();
            throw e;
        } catch (RuntimeException e) {
            jadx.close();
            log.warn("jadx could not load {}", nameOf(inputs), e);
            throw new InputException("Forja cannot open " + nameOf(inputs) + ": " + describe(e), e);
        } catch (Throwable e) {
            jadx.close();
            throw e;
        }
    }

    private static @Nullable TextStore textStore(List<Path> inputs, Options options) {
        if (options.onDisk() == null) return null;
        try {
            return TextStore.open(
                    options.onDisk().folder(),
                    options.onDisk().sha256(),
                    List.of(
                            options.onDisk().sha256(),
                            // jadx writes it in the code of a DEX or a JAR ("loaded from").
                            inputs.toString(),
                            jadxVersion(),
                            options.jadx().toString(),
                            TextStore.adapterBuild()));
        } catch (IOException | RuntimeException e) {
            log.warn("The code searched will not be kept on disk: {}", e.toString());
            return null;
        }
    }

    public static String jadxVersion() {
        return JadxDecompiler.getVersion();
    }

    /** Top-level classes. */
    public int classCount() {
        return tree.classCount();
    }

    /** The code that could not be read; null if all of it is here. */
    public @Nullable LeftOutCode leftOut() {
        return leftOut;
    }

    /** First level of the tree: the packages, then the resources (S2-10), if there are any. */
    public List<TreeNode> roots() {
        List<TreeNode> roots = tree.roots();
        if (resources.isEmpty()) return roots;
        var out = new java.util.ArrayList<>(roots);
        out.add(ResourceTree.rootNode());
        return out;
    }

    /**
     * Children of a package (subpackages, then classes) or of a class (its inner classes).
     *
     * @throws UnknownNodeException if the id does not exist
     */
    public List<TreeNode> children(String nodeId) {
        if (NodeIds.isResource(nodeId)) return resources.children(nodeId);
        return tree.children(nodeId);
    }

    /**
     * The tree pruned to the classes whose name contains {@code query} (see {@link
     * forja.protocol.TreeFilterParams}), with at most {@code limit} matches.
     *
     * @param checkCancelled called now and then during the walk; throws to stop it
     */
    public TreeFilterResult filter(String query, int limit, Runnable checkCancelled) {
        TreeFilterResult classes = tree.filter(query, limit, checkCancelled);
        // The resources' files after the classes (S2-10), in the room the classes left.
        int kept = Math.min(classes.matches(), limit);
        var files = resources.filter(query, limit - kept, checkCancelled);
        if (files.matches() == 0) return classes;
        var roots = new java.util.ArrayList<>(classes.roots());
        if (files.root() != null) roots.add(files.root());
        int matches = classes.matches() + files.matches();
        return new TreeFilterResult(roots, matches, matches > limit);
    }

    /**
     * A file of the APK's resources (S2-10): its text, its image or what it is.
     *
     * @throws UnknownNodeException if the id is not a resource file of the project
     */
    public ResourceContentResult resourceContent(String nodeId) {
        return resources.content(nodeId);
    }

    /**
     * The strings of one language (S2-11), from the {@code from}th row: a slice of them, and how
     * many rows each language has.
     */
    public ResourceStringsResult strings(String locale, int from, Runnable checkCancelled) {
        return strings.strings(locale, from, checkCancelled);
    }

    private Map<String, ClassNode> classesByAlias() {
        var byAlias = new HashMap<String, ClassNode>();
        tree.forEachClass(c -> byAlias.putIfAbsent(c.getClassInfo().getAliasFullName(), c));
        return byAlias;
    }

    /**
     * The ids of the classes by the name the Manifest gives them: the alias, as in {@link
     * #summary}, or else the original.
     */
    private UnaryOperator<String> manifestNames() {
        Map<String, ClassNode> byAlias = gate.reading(this::classesByAlias);
        return name -> {
            ClassNode cls = byAlias.get(name);
            if (cls == null) cls = tree.find(NodeIds.ofClass(name));
            return cls == null ? null : Ids.of(cls);
        };
    }

    /** What the Manifest says of the APK (S2-14). */
    public ApkSummaryResult summary(Runnable checkCancelled) {
        // jadx writes the names of a binary Manifest with the classes' aliases, "." before an inner
        // one; of a targetActivity it leaves the original.
        var byAlias = new HashMap<String, ClassNode>();
        // Both with the same names: behind the gate, no rename comes between them.
        ResourceTree.Manifest manifest =
                gate.reading(() -> {
                    byAlias.putAll(classesByAlias());
                    return resources.manifest();
                });
        if (manifest.text() == null) return ApkSummaryResult.without(manifest.why());
        checkCancelled.run();
        var classes =
                new ApkSummary.Classes() {
                    @Override
                    public ApkSummary.Found named(String name) {
                        ClassNode cls = byAlias.get(name);
                        return cls == null ? raw(name) : found(cls);
                    }

                    @Override
                    public ApkSummary.Found raw(String name) {
                        ClassNode cls = tree.find(NodeIds.ofClass(name));
                        return cls == null ? null : found(cls);
                    }

                    private ApkSummary.Found found(ClassNode cls) {
                        return new ApkSummary.Found(cls.getRawName(), Ids.of(cls));
                    }
                };
        return ApkSummary.read(manifest.text(), classes, checkCancelled);
    }

    /** What the APK's JavaScript is, if it is a React Native one (S3-14); else null. */
    public @Nullable ReactNative reactNative() {
        return ReactNativeApp.detect(jadx, resources);
    }

    /**
     * The functions and strings of a Hermes bytecode file (S3-14), from the {@code from}th of each:
     * a slice of both. The last file read is kept.
     *
     * @throws UnknownNodeException if the id is not a resource file of the project
     * @throws HermesFormatException if the file cannot be read
     */
    public HermesContentResult hermes(String nodeId, int from, Runnable checkCancelled) {
        Parsed parsed = lastHermes;
        if (parsed == null || !parsed.nodeId.equals(nodeId)) {
            lastHermes = parsed = new Parsed(nodeId, resources.hermesFile(nodeId, checkCancelled));
        }
        HermesFile file = parsed.file;
        return new HermesContentResult(
                file.version(),
                file.functionCount(),
                file.stringCount(),
                file.functions().size(),
                file.strings().size(),
                slice(file.functions(), from).stream()
                        .map(f -> List.<Object>of(f.name(), f.params(), f.size(), f.offset()))
                        .toList(),
                slice(file.strings(), from).stream()
                        .map(s -> List.<Object>of(s.text(), s.identifier()))
                        .toList(),
                file.cut());
    }

    private static final int HERMES_SLICE = 5_000;

    private static <T> List<T> slice(List<T> all, int from) {
        return all.subList(
                Math.min(from, all.size()), (int) Math.min((long) from + HERMES_SLICE, all.size()));
    }

    private record Parsed(String nodeId, HermesFile file) {}

    private volatile @Nullable Parsed lastHermes;

    /** For a search: it does not take the place of the file whose table is being read. */
    private HermesFile searchedHermes(String nodeId, Runnable checkCancelled) {
        Parsed kept = lastHermes;
        if (kept != null && kept.nodeId.equals(nodeId)) return kept.file;
        HermesFile file = resources.hermesFile(nodeId, checkCancelled);
        if (kept == null) lastHermes = new Parsed(nodeId, file);
        return file;
    }

    /**
     * Decompiles a class (or takes it from the cache). An inner class is answered with its
     * top-level class, where its declaration is among the annotations.
     *
     * @throws UnknownNodeException if the id is not a class of the project
     */
    public ClassCodeResult classCode(String classId) {
        ClassNode top = tree.clazz(classId).getTopParentClass();
        // The annotations too read the names: no rename between the code and them.
        return gate.reading(() -> {
            ICodeInfo info = codeInfo(top);
            return new ClassCodeResult(Ids.of(top), info.getCodeStr(), Annotations.of(top, info));
        });
    }

    /**
     * How far {@link #classCode} is with a class; to be asked for before it, and closed after.
     *
     * @throws UnknownNodeException if the id is not a class of the project
     */
    public DecompileProgress.Watch watch(String classId) {
        return progress.watch(tree.clazz(classId).getTopParentClass());
    }

    /** Behind the gate: unloading a class while it decompiles would break it. */
    private ICodeInfo codeInfo(ClassNode top) {
        return gate.reading(() -> {
            boolean fresh = !cache.contains(top.getRawName());
            ICodeInfo info = marks.code(top);
            if (fresh) gate.decompiled();
            return info;
        });
    }

    /**
     * The smali of a class (S2-09), with the classes and members it names as annotations. Like
     * {@link #classCode}, an inner class is answered with its top-level class, whose smali holds
     * it. Nothing is decompiled: jadx disassembles the class from the dex, once, and keeps it.
     *
     * @throws UnknownNodeException if the id is not a class of the project
     */
    public ClassCodeResult classSmali(String classId) {
        ClassNode top = tree.clazz(classId).getTopParentClass();
        String code = smali(top);
        return new ClassCodeResult(Ids.of(top), code, SmaliAnnotations.of(code, tree::find));
    }

    /** Behind the gate too: unloading a class drops the smali jadx keeps of it. */
    private String smali(ClassNode top) {
        return gate.reading(() -> SmaliUtils.together(top::getDisassembledCode));
    }

    /**
     * Follows a value through the functions of the project (S3-16), from where the code of {@code
     * classId} shows it, for a while: see {@link forja.protocol.TraceStartParams}.
     *
     * @param checkCancelled called between steps; throws to stop
     * @throws UnknownNodeException if the class is not one of the project
     * @throws UnknownTraceException if what is there is not a value the bytecode has
     */
    public TraceResult startTrace(
            String classId,
            @Nullable String nodeId,
            int start,
            int limit,
            Runnable checkCancelled) {
        ClassNode top = tree.clazz(classId).getTopParentClass();
        return traces.start(top, nodeId, start, limit, checkCancelled);
    }

    /**
     * Goes on with a trace for a while.
     *
     * @throws UnknownTraceException if it is not open: it was closed, or many came after it
     */
    public TraceResult continueTrace(int trace, Runnable checkCancelled) {
        return traces.more(trace, checkCancelled);
    }

    /**
     * Follows for a while what a trace left out for lack of room.
     *
     * @param from the node to go on from; null for all
     * @param more how many functions more the graph may have, up to {@code most} in all
     * @throws UnknownTraceException if it is not open
     */
    public TraceResult expandTrace(
            int trace, @Nullable String from, int more, int most, Runnable checkCancelled) {
        return traces.expand(trace, from, more, most, checkCancelled);
    }

    public void closeTrace(int trace) {
        traces.close(trace);
    }

    /**
     * Where the code shows a place of a trace; it may decompile the class.
     *
     * @throws UnknownNodeException if the method is not one of the project
     */
    public TracePlaceResult tracePlace(TracePoint point) {
        return traces.place(point);
    }

    /**
     * The flow graph of a method (S2-16), with its code in the view asked for: see {@link
     * forja.protocol.MethodCfgResult}. The Java view may decompile the class.
     *
     * @param view {@code java} or {@code smali}
     * @param checkCancelled called between steps; throws to stop
     * @throws UnknownNodeException if the method is not one of the project
     * @throws NoCodeException if it has no code, or it cannot be read
     */
    public MethodCfgResult methodCfg(String methodId, String view, Runnable checkCancelled) {
        int arrow = methodId.indexOf("->");
        if (arrow < 0) throw new UnknownNodeException(methodId);
        String classId = methodId.substring(0, arrow);
        ClassNode cls = tree.find(classId);
        // The methods of the classes the tree leaves out are in the smali all the same.
        if (cls == null && classId.startsWith("L") && classId.endsWith(";")) {
            cls = jadx.getRoot().resolveRawClass(TraceCode.name(classId));
        }
        ClassNode top = cls == null ? null : listed(cls);
        if (top == null) throw new UnknownNodeException(classId);
        MethodNode mth = cls.searchMethodByShortId(methodId.substring(arrow + 2));
        if (mth == null) throw new UnknownNodeException(methodId);
        // Behind the gate: the graph is kept, and a rename drops the kept ones.
        ClassNode holder = top;
        return gate.reading(() -> flows.of(holder, mth, view, checkCancelled));
    }

    /**
     * A method as a Frida script names it (S3-06), of any class of the APK. Nothing is decompiled.
     *
     * @throws UnknownNodeException if the id is not one of a method of the APK
     */
    public MethodSignatureResult methodSignature(String methodId) {
        int arrow = methodId.indexOf("->");
        String classId = arrow < 0 ? "" : methodId.substring(0, arrow);
        // The classes the tree leaves out run all the same.
        ClassNode cls =
                classId.length() > 2 && NodeIds.isClass(classId)
                        ? jadx.getRoot().resolveRawClass(TraceCode.name(classId))
                        : null;
        MethodNode mth =
                cls == null ? null : cls.searchMethodByShortId(methodId.substring(arrow + 2));
        if (mth == null) throw new UnknownNodeException(methodId);
        return Signatures.of(methodId, mth);
    }

    /**
     * The calls of and to the functions of a class (S2-18), any class of the APK: see {@link
     * forja.protocol.ClassCallsResult}. Nothing is decompiled. It waits for the trace under way.
     *
     * @param checkCancelled called between steps; throws to stop
     * @throws UnknownNodeException if the class is not one of the project
     */
    public ClassCallsResult classCalls(String classId, Runnable checkCancelled) {
        ClassNode cls = tree.find(classId);
        // The ones the tree leaves out have functions that are called all the same.
        if (cls == null && NodeIds.isClass(classId)) {
            cls = jadx.getRoot().resolveRawClass(TraceCode.name(classId));
        }
        if (cls == null) throw new UnknownNodeException(classId);
        ClassNode found = cls;
        return traces.withCode(code -> Calls.of(code, found, classId, checkCancelled));
    }

    /** The top-level class of the tree whose code and smali hold {@code cls}; null if none does. */
    private @Nullable ClassNode listed(ClassNode cls) {
        return tree.find(Ids.of(cls)) == null ? hidden.get(cls) : cls.getTopParentClass();
    }

    /**
     * What a note written on a line of the code of {@code classId} is tied to (S3-05): see {@link
     * forja.protocol.NoteAnchorParams}. The Java view may decompile the class.
     *
     * @param view {@code java} or {@code smali}
     * @throws UnknownNodeException if the class is not one of the project
     */
    public NoteAnchor noteAnchor(
            String classId, String view, int position, Runnable checkCancelled) {
        ClassNode top = tree.clazz(classId).getTopParentClass();
        checkCancelled.run();
        return view.equals(TracePlaceResult.JAVA)
                ? NotePlaces.anchorInJava(top, codeInfo(top), position, checkCancelled)
                : NotePlaces.anchorInSmali(top, smali(top), position, checkCancelled);
    }

    /**
     * Where the code of {@code classId} shows each anchor; null for one that is not of its
     * top-level class. The Java view may decompile the class.
     *
     * @throws UnknownNodeException if the class is not one of the project
     */
    public List<NotePlace> notePlaces(
            String classId, String view, List<NoteAnchor> anchors, Runnable checkCancelled) {
        ClassNode top = tree.clazz(classId).getTopParentClass();
        checkCancelled.run();
        return view.equals(TracePlaceResult.JAVA)
                ? NotePlaces.placesInJava(top, codeInfo(top), anchors, checkCancelled)
                : NotePlaces.placesInSmali(top, smali(top), anchors, checkCancelled);
    }

    /**
     * The names of some classes, methods and fields; null for one the APK does not have. Nothing is
     * decompiled.
     */
    public List<NodeDescription> describe(List<String> ids, Runnable checkCancelled) {
        var out = new java.util.ArrayList<NodeDescription>(ids.size());
        var held = new HashMap<ClassNode, List<ClassNode>>(); // by top-level class
        for (String id : ids) {
            checkCancelled.run();
            int arrow = id.indexOf("->");
            String classId = arrow < 0 ? id : id.substring(0, arrow);
            ClassNode cls = tree.find(classId);
            if (cls == null && classId.length() > 2 && NodeIds.isClass(classId)) {
                cls = jadx.getRoot().resolveRawClass(TraceCode.name(classId));
            }
            ClassNode top = cls == null ? null : listed(cls);
            out.add(
                    top == null
                            ? null
                            : NotePlaces.describe(
                                    id, cls, top, held.computeIfAbsent(top, NotePlaces::held)));
        }
        return out;
    }

    /**
     * The calls around some functions (S2-19): see {@link forja.protocol.MethodCallsResult}.
     * Nothing is decompiled. It waits for the trace under way.
     *
     * @param shown the functions on screen, at most {@link #MAX_SHOWN_CALLS}
     * @param open one of them to open, or null
     * @param callers whether to open who calls it, or else what it calls
     * @param more how many of those to add, at most {@link #MAX_MORE_CALLS}
     * @throws UnknownNodeException if an id is not one of a function
     */
    public MethodCallsResult methodCalls(
            List<String> shown,
            @Nullable String open,
            boolean callers,
            int more,
            Runnable checkCancelled) {
        return methodCalls(shown, open, callers, more, COUNTING, checkCancelled);
    }

    /** The same, with the time that counting may take. */
    public MethodCallsResult methodCalls(
            List<String> shown,
            @Nullable String open,
            boolean callers,
            int more,
            Duration counting,
            Runnable checkCancelled) {
        return traces.withCalls((code, cache) ->
                Calls.around(code, cache, shown, open, callers, more, counting, checkCancelled));
    }

    /**
     * The classes jadx writes where they are used (a lambda's, an anonymous one) and leaves out of
     * the tree, each with the listed class whose code and smali hold it.
     */
    private static Map<ClassNode, ClassNode> hidden(PackageTree tree) {
        var out = new HashMap<ClassNode, ClassNode>();
        for (ClassNode top : tree.topLevel()) {
            var inside = new HashSet<ClassNode>();
            top.getInnerAndInlinedClassesRecursive(inside);
            for (ClassNode cls : inside) {
                if (tree.find(Ids.of(cls)) == null) out.put(cls, top);
            }
        }
        return out;
    }

    /**
     * The top-level classes whose code may use a class, a method or a field (S2-04), as tree nodes,
     * by full name. Nothing is decompiled.
     *
     * @throws UnknownNodeException if the id is not a class, method or field of the project
     */
    public UsagesResult usages(String nodeId, boolean everywhere) {
        if (!Usages.searchable(nodeId)) throw new UnknownNodeException(String.valueOf(nodeId));
        var found = Usages.classes(tree, this::listed, jadx.getRoot(), uses, nodeId, everywhere);
        return new UsagesResult(
                found.classes().stream().map(tree::classNode).toList(),
                found.partial(),
                found.used().stream().map(Ids::of).toList());
    }

    /** As {@link #usages(String, boolean)}, the classes jadx lists. */
    public UsagesResult usages(String nodeId) {
        return usages(nodeId, false);
    }

    /**
     * Where a symbol is used in the code of {@code classId}'s top-level class: the code is
     * decompiled (or taken from the cache), and its annotations give the places.
     *
     * @throws UnknownNodeException if the class is not one of the project
     */
    public UsagesInResult usagesIn(String nodeId, String classId) {
        return usagesIn(nodeId, classId, () -> {});
    }

    /**
     * As {@link #usagesIn(String, String)}. Asked for class after class, it is a search: it frees
     * what jadx keeps of the classes decompiled, and can be cancelled while it waits to.
     */
    public UsagesInResult usagesIn(String nodeId, String classId, Runnable checkCancelled) {
        gate.sweepIfDue(checkCancelled);
        ClassCodeResult code = classCode(classId);
        gate.sweepIfDue(checkCancelled);
        return new UsagesInResult(
                code.classId(),
                Usages.places(
                        code.code(),
                        code.annotations(),
                        nodeId,
                        Usages.arity(tree, nodeId),
                        Usages.overriddenIds(tree, nodeId)));
    }

    /**
     * Classes, methods and fields whose name matches {@code query} fuzzily (S2-05): classes first.
     * The index is built on the first search, then kept.
     *
     * @param checkCancelled called now and then during the search; throws to stop it
     */
    public SymbolSearchResult searchSymbols(String query, int limit, Runnable checkCancelled) {
        return symbols(checkCancelled).search(query, limit, checkCancelled);
    }

    /**
     * The classes, methods and fields whose name matches (S2-07): see {@link SymbolIndex#grep}.
     *
     * @param checkCancelled called now and then during the search; throws to stop it
     */
    public SymbolSearchResult searchNames(TextMatcher matcher, int limit, Runnable checkCancelled) {
        return symbols(checkCancelled).grep(matcher, limit, search.classRank(), checkCancelled);
    }

    /**
     * A slice of a search in the code or the resources (S2-07): see {@link
     * forja.protocol.SearchTextParams}. It decompiles the classes not searched before.
     *
     * @param resources whether to search the resources, not the code
     * @param checkCancelled called between items and within them; throws to stop the search
     */
    public SearchTextResult searchText(
            TextMatcher matcher, boolean resources, int from, int to, Runnable checkCancelled) {
        return resources
                ? search.resources(matcher, from, to, checkCancelled)
                : search.code(matcher, from, to, checkCancelled);
    }

    /**
     * Gives a class, method, field, parameter or local variable another name, or with a null name
     * the one it had before the user's (S3-01): see {@link forja.protocol.NodeRenameResult}. Only a
     * variable needs its class decompiled; its users are never decompiled here.
     */
    public NodeRenameResult rename(String nodeId, @Nullable String name) {
        return rename(nodeId, name, () -> {});
    }

    /**
     * As {@link #rename(String, String)}. It waits for the classes being decompiled, without
     * holding back the others.
     *
     * @param checkCancelled called while waiting; throws to stop, and then nothing changes
     */
    public NodeRenameResult rename(String nodeId, @Nullable String name, Runnable checkCancelled) {
        return rename(nodeId, name, checkCancelled, () -> {});
    }

    /**
     * As {@link #rename(String, String, Runnable)}.
     *
     * @param begin called once the wait is over, just before the first change: throws to stop, and
     *     then nothing changes. After it, the rename is done whether or not it is still wanted.
     */
    public NodeRenameResult rename(
            String nodeId, @Nullable String name, Runnable checkCancelled, Runnable begin) {
        oneAtATime(checkCancelled);
        try {
            return VarIds.isVarId(nodeId)
                    ? renameVariable(nodeId, name, checkCancelled, begin)
                    : renameNode(nodeId, name, checkCancelled, begin);
        } finally {
            renaming.unlock();
        }
    }

    /** Takes {@link #renaming}. */
    private void oneAtATime(Runnable checkCancelled) {
        try {
            while (!renaming.tryLock(WAIT_SLICE_MS, TimeUnit.MILLISECONDS)) checkCancelled.run();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new CancellationException("Interrupted while waiting to rename");
        }
    }

    private NodeRenameResult renameNode(
            String nodeId, @Nullable String name, Runnable checkCancelled, Runnable begin) {
        NodeRenameResult result =
                changingNames(
                        checkCancelled,
                        () -> {
                            begin.run();
                            Renames.Outcome done = alsoShowing(renames.rename(nodeId, name));
                            search.words(renames.words());
                            forget(done.changed());
                            apply(done);
                            return new NodeRenameResult(
                                    done.name(),
                                    done.refused(),
                                    done.changed().stream().map(Ids::of).sorted().toList(),
                                    done.family());
                        });
        // Out of the gate: a trace holds its lock while it reads code.
        if (!result.changed().isEmpty()) traces.renamed();
        return result;
    }

    /**
     * Adds to what changed the classes whose kept code writes one of the names jadx writes where no
     * list of uses says (see {@link Renames}). What is not kept is decompiled anew when asked for.
     */
    private Renames.Outcome alsoShowing(Renames.Outcome done) {
        if (done.written().isEmpty()) return done;
        Predicate<String> writes =
                code -> done.written().stream().anyMatch(n -> CodeNames.hasWord(code, n));
        var keys = new HashSet<>(cache.keysWhere(writes));
        keys.addAll(search.keptWhere(writes));
        if (keys.isEmpty()) return done;
        var changed = new LinkedHashSet<>(done.changed());
        for (ClassNode top : tree.topLevel()) {
            if (keys.contains(top.getRawName())) changed.add(top);
        }
        return done.withChanged(changed);
    }

    /** A variable is only in its own class, whose code says what it is called and can be. */
    private NodeRenameResult renameVariable(
            String renameId, @Nullable String name, Runnable checkCancelled, Runnable begin) {
        Renames.Variable var = renames.variable(renameId, name);
        if (var.refused() != null) return refusedVariable("", var.refused());
        ClassCodeResult code = classCode(Ids.of(var.top()));
        String current = VarIds.nameIn(code, renameId);
        if (current == null) {
            return refusedVariable("", new RenameRefusal(RenameRefusal.UNKNOWN, null));
        }
        String before = renames.variableName(renameId);
        if (name == null ? before == null : name.equals(current)) {
            return new NodeRenameResult(current, null, List.of(), List.of());
        }
        if (name != null) {
            String holder = VarIds.holderOf(code, renameId, name);
            if (holder != null) {
                return refusedVariable(current, new RenameRefusal(RenameRefusal.TAKEN, holder));
            }
        }
        setVariable(renameId, name, var.top(), checkCancelled, begin);
        String now = VarIds.nameIn(classCode(Ids.of(var.top())), renameId);
        if (now == null || (name != null && !now.equals(name))) {
            // jadx did not take it: as it was, whether or not the request is still wanted.
            setVariable(renameId, before, var.top(), () -> {}, () -> {});
            return refusedVariable(current, new RenameRefusal(RenameRefusal.NOT_RENAMABLE, null));
        }
        return new NodeRenameResult(now, null, List.of(Ids.of(var.top())), List.of());
    }

    private static NodeRenameResult refusedVariable(String name, RenameRefusal refused) {
        return new NodeRenameResult(name, refused, List.of(), List.of());
    }

    private void setVariable(
            String renameId,
            @Nullable String name,
            ClassNode top,
            Runnable checkCancelled,
            Runnable begin) {
        changingNames(
                checkCancelled,
                () -> {
                    begin.run();
                    renames.setVariable(renameId, name);
                    forget(Set.of(top));
                    return null;
                });
    }

    /**
     * Replaces all the names the user gave (S3-01), in one go: meant for when the project opens, so
     * everything decompiled is dropped rather than worked out class by class.
     */
    public RenamesSetResult setRenames(List<RenameEntry> entries) {
        return setRenames(entries, () -> {});
    }

    /** As {@link #setRenames(List)}; see {@link #rename(String, String, Runnable)}. */
    public RenamesSetResult setRenames(List<RenameEntry> entries, Runnable checkCancelled) {
        oneAtATime(checkCancelled);
        try {
            RenamesSetResult result =
                    changingNames(
                            checkCancelled,
                            () -> {
                                Renames.Outcome done = renames.set(entries);
                                cache.clear();
                                search.renamed(done.changed(), renames.words());
                                flows.clear();
                                unloadProcessed();
                                renames.unloadInlined(tree.topLevel(), marks);
                                apply(done);
                                return new RenamesSetResult(done.notDone());
                            });
            traces.renamed();
            return result;
        } finally {
            renaming.unlock();
        }
    }

    /** Whether some names could be given (S3-13); see {@link Renames#check}. */
    public RenamesCheckResult checkRenames(List<RenameEntry> entries, Runnable checkCancelled) {
        oneAtATime(checkCancelled);
        try {
            return new RenamesCheckResult(renames.check(entries, checkCancelled));
        } finally {
            renaming.unlock();
        }
    }

    /** With nothing decompiling, and the symbol index not being built. */
    private <T> T changingNames(Runnable checkCancelled, Supplier<T> change) {
        return gate.exclusively(symbolsBuild, checkCancelled, change);
    }

    /** Drops what was decompiled of these top-level classes: it is read again when asked for. */
    private void forget(Set<ClassNode> tops) {
        if (tops.isEmpty()) return;
        for (ClassNode top : tops) {
            cache.remove(top.getRawName());
            search.forget(top.getRawName());
            if (top.getState() == ProcessState.PROCESS_COMPLETE) marks.unload(top);
        }
        renames.unloadInlined(tops, marks);
        flows.clear();
    }

    /** The tree and the symbol index take the new names. */
    private void apply(Renames.Outcome done) {
        if (done.classes().isEmpty() && done.members().isEmpty()) return;
        tree.renamed(done.classes(), done.membersOf());
        SymbolIndex built = symbols;
        if (built != null) symbols = built.with(renames.entries(done));
    }

    /**
     * Frees what jadx keeps of the classes it processed: the dependencies of every class decompiled
     * stay loaded, about half a megabyte each. Called behind the gate, with nothing decompiling.
     */
    private void unloadProcessed() {
        for (ClassNode cls : tree.topLevel()) {
            if (cls.getState() == ProcessState.PROCESS_COMPLETE) marks.unload(cls);
        }
    }

    /** Top-level classes jadx keeps processed (for tests and diagnostics). */
    public int processedClasses() {
        return (int)
                tree.topLevel().stream()
                        .filter(c -> c.getState() == ProcessState.PROCESS_COMPLETE)
                        .count();
    }

    /** Classes decompiled since the project opened (for tests and diagnostics). */
    public long decompiledClasses() {
        return gate.total();
    }

    /**
     * The symbol index, built on first use: one thread builds it and the others wait. Both can be
     * cancelled: a waiting request stops waiting (it holds a worker), and a cancelled build stops
     * and leaves nothing behind, so the next request starts it again.
     */
    private SymbolIndex symbols(Runnable checkCancelled) {
        SymbolIndex built = symbols;
        if (built != null) return built;
        while (true) {
            checkCancelled.run();
            try {
                if (symbolsBuild.tryLock(SYMBOLS_WAIT_SLICE_MS, TimeUnit.MILLISECONDS)) {
                    try {
                        if (symbols == null)
                            symbols = SymbolIndex.of(tree.topLevel(), checkCancelled);
                        return symbols;
                    } finally {
                        symbolsBuild.unlock();
                    }
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new CancellationException("Interrupted while waiting for the symbol index");
            }
        }
    }

    /** How often a request waiting for the symbol index checks whether it was cancelled. */
    private static final long SYMBOLS_WAIT_SLICE_MS = 20;

    /** How often a rename waiting for another checks whether it was cancelled. */
    private static final long WAIT_SLICE_MS = 20;

    /**
     * How many names the symbol index holds, building it if needed: the engine builds it as soon as
     * a project opens, so the first search does not wait.
     */
    public int symbolCount(Runnable checkCancelled) {
        return symbols(checkCancelled).size();
    }

    /** As {@link #symbolCount(Runnable)}, not cancellable (for tests and timing). */
    public int symbolCount() {
        return symbolCount(() -> {});
    }

    /** Decompiled classes currently in the cache (for tests and diagnostics). */
    public int cachedClasses() {
        return cache.size();
    }

    /** Frees jadx's memory. Idempotent. */
    @Override
    public void close() {
        if (closed.compareAndSet(false, true)) {
            search.close();
            flows.clear();
            jadx.close();
        }
    }

    /** jadx lists each input file among the resources: those do not count. */
    private static boolean hasResources(JadxDecompiler jadx, List<Path> inputs) {
        var inputNames = inputs.stream().map(p -> p.toFile().getPath()).toList();
        return jadx.getResources().stream()
                .anyMatch(r -> !inputNames.contains(r.getOriginalName()));
    }

    private static String nameOf(List<Path> inputs) {
        return inputs.size() == 1
                ? inputs.getFirst().getFileName().toString()
                : inputs.size() + " files";
    }

    private static String describe(Throwable e) {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        String msg = root.getMessage();
        return msg == null || msg.isBlank() ? root.getClass().getSimpleName() : msg;
    }
}
