package forja.server;

import forja.adapter.HermesFormatException;
import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.NoCodeException;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.adapter.UnknownNodeException;
import forja.adapter.UnknownTraceException;
import forja.protocol.ApkSummaryResult;
import forja.protocol.ClassCallsParams;
import forja.protocol.ClassCallsResult;
import forja.protocol.ClassCodeParams;
import forja.protocol.ClassCodeResult;
import forja.protocol.ErrorCodes;
import forja.protocol.HermesContentParams;
import forja.protocol.HermesContentResult;
import forja.protocol.JadxOptions;
import forja.protocol.MethodCallsParams;
import forja.protocol.MethodCallsResult;
import forja.protocol.MethodCfgParams;
import forja.protocol.MethodCfgResult;
import forja.protocol.MethodSignatureParams;
import forja.protocol.MethodSignatureResult;
import forja.protocol.NodeDescribeParams;
import forja.protocol.NodeDescribeResult;
import forja.protocol.NodeIds;
import forja.protocol.NodeRenameParams;
import forja.protocol.NodeRenameResult;
import forja.protocol.NoteAnchor;
import forja.protocol.NoteAnchorParams;
import forja.protocol.NotePlacesParams;
import forja.protocol.NotePlacesResult;
import forja.protocol.OpenPhase;
import forja.protocol.OpenProjectParams;
import forja.protocol.OpenProjectResult;
import forja.protocol.ProjectSummary;
import forja.protocol.RenameEntry;
import forja.protocol.RenamesCheckResult;
import forja.protocol.RenamesSetParams;
import forja.protocol.RenamesSetResult;
import forja.protocol.ResourceContentParams;
import forja.protocol.ResourceContentResult;
import forja.protocol.ResourceStringsParams;
import forja.protocol.ResourceStringsResult;
import forja.protocol.SearchNamesParams;
import forja.protocol.SearchTextParams;
import forja.protocol.SearchTextResult;
import forja.protocol.SymbolSearchParams;
import forja.protocol.SymbolSearchResult;
import forja.protocol.TraceExpandParams;
import forja.protocol.TraceParams;
import forja.protocol.TracePlaceResult;
import forja.protocol.TracePoint;
import forja.protocol.TraceResult;
import forja.protocol.TraceStartParams;
import forja.protocol.TreeChildrenParams;
import forja.protocol.TreeChildrenResult;
import forja.protocol.TreeFilterParams;
import forja.protocol.TreeFilterResult;
import forja.protocol.UsagesInParams;
import forja.protocol.UsagesInResult;
import forja.protocol.UsagesParams;
import forja.protocol.UsagesResult;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Function;
import java.util.regex.PatternSyntaxException;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The open project: {@code project/open}, {@code project/close}, {@code tree/children}, {@code
 * tree/filter}, {@code class/code}, {@code class/smali}, {@code class/calls}, {@code method/calls},
 * {@code method/signature}, {@code method/cfg}, {@code resource/content}, {@code resource/strings},
 * {@code apk/summary}, {@code hermes/content}, {@code node/usages}, {@code node/usagesIn}, {@code
 * symbols/search}, {@code search/names}, {@code search/text} and {@code trace/*}. One project at a
 * time.
 *
 * <ul>
 *   <li>Requests that read the project hold a read lock while they use it; opening and closing swap
 *       it under the write lock. A project is never closed while a request is using it: one that
 *       does not end makes the open fail with {@link ErrorCodes#PROJECT_BUSY} (#195).
 *   <li>Opens and closes run one at a time on their own thread, never on the shared workers: a load
 *       of 25 s must not keep the tree and the code waiting.
 *   <li>Decompiles run on their own threads, never on the shared workers either: jadx cannot stop a
 *       class halfway, so a few slow ones would hold every worker and leave {@code tree/children}
 *       and {@code tree/filter} waiting.
 *   <li>A new {@code project/open} cancels the one still pending, if any.
 *   <li>An open that ends cancelled leaves no project behind, even if it was cancelled right after
 *       loading.
 * </ul>
 */
public final class ProjectService {

    private static final Logger log = LoggerFactory.getLogger(ProjectService.class);

    static final int MAX_FILTER_QUERY = 200;
    static final int DEFAULT_FILTER_LIMIT = 2_000;
    static final int MAX_FILTER_LIMIT = 10_000;
    static final int MAX_SYMBOL_QUERY = 64;
    static final int DEFAULT_SYMBOL_LIMIT = 50;
    static final int MAX_SYMBOL_LIMIT = 500;
    static final int MAX_SEARCH_QUERY = 512;
    static final int DEFAULT_NAMES_LIMIT = 500;
    static final int MAX_NAMES_LIMIT = 2_000;
    static final int MAX_SEARCH_SLICE = 256;

    /** How long an open waits for the requests of the project before it. */
    static final long BUSY_WAIT_MS = 2_000;

    /** The longest it holds the new requests back without looking whether it was cancelled. */
    private static final long WAIT_SLICE_MS = 100;

    static final int DEFAULT_TRACE_LIMIT = 100;
    static final int MAX_TRACE_LIMIT = 1_500;

    private final Tasks tasks;
    private final JadxProject.Options options;
    private final ExecutorService opener =
            Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "forja-opener");
                t.setDaemon(true);
                return t;
            });
    private final Executor decompilers;

    /** Tells how far the classes being decompiled are, without stopping them. */
    private final ScheduledExecutorService teller =
            Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "forja-teller");
                t.setDaemon(true);
                return t;
            });

    private static final long FIRST_TOLD_MS = 150;
    private static final long TELL_EVERY_MS = 250;

    /** Where the text searches run, apart: the class the user opens must not queue behind one. */
    private final Executor searchers = newSearchers(Runtime.getRuntime().availableProcessors());

    /**
     * Where the traces and the call graphs run, one at a time: they share what they read (S3-16).
     */
    private final Executor tracer;

    /**
     * Where the renames run, one at a time and in the order they came: one may wait minutes for a
     * class being decompiled, and must not hold a shared worker meanwhile.
     */
    private final Executor renamer =
            Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "forja-renamer");
                t.setDaemon(true);
                return t;
            });

    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock(true);
    private JadxProject current; // guarded by lock

    /** The project is about to be replaced: nothing new begins with it. */
    private volatile boolean leaving;

    private volatile CompletableFuture<?> pendingOpen;

    /**
     * The {@code class/calls}, {@code method/calls}, {@code resource/strings} and the like under
     * way: a new project cancels them.
     */
    private final Set<CompletableFuture<?>> slow = ConcurrentHashMap.newKeySet();

    /** The symbol index being built for the open project: a new open or a close cancels it. */
    private volatile CompletableFuture<?> indexing;

    public ProjectService(Tasks tasks, JadxProject.Options options) {
        this(
                tasks,
                options,
                newDecompilers(Runtime.getRuntime().availableProcessors()),
                newTracer());
    }

    /** With threads for {@code class/code} and for {@code class/calls} (tests hold them back). */
    ProjectService(
            Tasks tasks, JadxProject.Options options, Executor decompilers, Executor tracer) {
        this.tasks = tasks;
        this.options = options;
        this.decompilers = decompilers;
        this.tracer = tracer;
    }

    static ExecutorService newTracer() {
        return Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "forja-tracer");
            t.setDaemon(true);
            return t;
        });
    }

    /**
     * Threads for decompiling: one per core but one, at least two, like the shared pool. A class
     * the user left keeps decompiling (jadx cannot stop it), so with a single thread the next class
     * would wait for it.
     */
    static ExecutorService newDecompilers(int cores) {
        int size = Math.max(2, cores - 1);
        var counter = new AtomicInteger();
        return Executors.newFixedThreadPool(
                size,
                r -> {
                    var t = new Thread(r, "forja-decompiler-" + counter.incrementAndGet());
                    t.setDaemon(true);
                    return t;
                });
    }

    /**
     * Threads for searching text: half the cores, from one to six, below the priority of the rest.
     */
    static ExecutorService newSearchers(int cores) {
        var counter = new AtomicInteger();
        return Executors.newFixedThreadPool(
                Math.clamp(cores / 2, 1, 6),
                r -> {
                    var t = new Thread(r, "forja-searcher-" + counter.incrementAndGet());
                    t.setDaemon(true);
                    t.setPriority(Thread.NORM_PRIORITY - 1);
                    return t;
                });
    }

    /**
     * Opens an APK, replacing the open project. The file is checked and read first; if that fails
     * or is cancelled, the open project stays as it was. Once loading starts the previous project
     * is closed, even if the load then fails: two big APKs may not fit in memory at once.
     */
    @JsonRequest("project/open")
    public CompletableFuture<OpenProjectResult> open(OpenProjectParams params) {
        Path path;
        try {
            path = Path.of(params == null || params.path() == null ? "" : params.path());
        } catch (InvalidPathException e) {
            return invalidParams("project/open needs a valid path: " + e.getMessage());
        }
        if (!path.isAbsolute() || path.getFileName() == null) {
            return invalidParams("project/open needs the absolute path of a file.");
        }
        JadxOptions jadx = params.options() == null ? JadxOptions.DEFAULTS : params.options();
        if (!jadx.isValid()) {
            return invalidParams(
                    "project/open takes these levels of comments: " + JadxOptions.COMMENTS_LEVELS);
        }
        Path cacheDir = null;
        if (params.cacheDir() != null) {
            try {
                cacheDir = Path.of(params.cacheDir());
            } catch (InvalidPathException e) {
                return invalidParams("project/open needs a valid cacheDir: " + e.getMessage());
            }
            if (!cacheDir.isAbsolute()) {
                return invalidParams("project/open needs the absolute path of the cacheDir.");
            }
        }
        Path keepIn = cacheDir;

        cancelPendingOpen();
        var installed = new AtomicReference<JadxProject>();
        CompletableFuture<OpenProjectResult> future =
                tasks.submit(
                        "Open " + path.getFileName(),
                        params.progressToken(),
                        opener,
                        ctx -> openNow(path, jadx, keepIn, ctx, installed));
        pendingOpen = future;
        // The symbol index (S2-05) takes about a second on an APK of 30 000 classes: built as soon
        // as the project is open, the first search does not wait for it. Under the read lock like
        // any request, so a new open or a close cancels it rather than wait for it.
        future.thenRun(() ->
                indexing =
                        tasks.submit(
                                "Index symbols",
                                null,
                                ctx -> withProject(p -> p.symbolCount(ctx::checkCancelled))));
        // The app was told "cancelled": no project may stay behind (see openNow for the rest).
        // Async: this runs on the canceller's thread, maybe lsp4j's reader, which must not wait.
        future.whenCompleteAsync((r, e) -> {
            if (future.isCancelled()) discard(installed.get());
        });
        return future;
    }

    /** Closes the project; also cancels an open still pending. */
    @JsonRequest("project/close")
    public CompletableFuture<Object> close() {
        cancelPendingOpen();
        return tasks.submit(
                "Close project",
                null,
                opener,
                ctx -> {
                    install(null, ctx);
                    return null;
                });
    }

    /** Children of a node; a {@code null} id (or params) asks for the roots. */
    @JsonRequest("tree/children")
    public CompletableFuture<TreeChildrenResult> children(TreeChildrenParams params) {
        String id = params == null ? null : params.nodeId();
        return tasks.submit(
                "Tree",
                null,
                ctx ->
                        withProject(p ->
                                new TreeChildrenResult(id == null ? p.roots() : p.children(id))));
    }

    /**
     * The tree pruned to the classes whose name matches. Cancellable: the app sends a new one on
     * every keystroke and cancels the previous.
     */
    @JsonRequest("tree/filter")
    public CompletableFuture<TreeFilterResult> filter(TreeFilterParams params) {
        String query = params == null || params.query() == null ? "" : params.query().strip();
        if (query.isEmpty()) return invalidParams("tree/filter needs a query.");
        if (query.length() > MAX_FILTER_QUERY) {
            return invalidParams("tree/filter takes at most " + MAX_FILTER_QUERY + " characters.");
        }
        int limit = params.limit() == null ? DEFAULT_FILTER_LIMIT : params.limit();
        if (limit < 1 || limit > MAX_FILTER_LIMIT) {
            return invalidParams("tree/filter needs a limit from 1 to " + MAX_FILTER_LIMIT + ".");
        }
        return tasks.submit(
                "Filter tree",
                null,
                ctx -> withProject(p -> p.filter(query, limit, ctx::checkCancelled)));
    }

    /**
     * Classes, methods and fields whose name matches a query fuzzily (S2-05). Cancellable: the app
     * sends one on every keystroke and cancels the previous.
     */
    @JsonRequest("symbols/search")
    public CompletableFuture<SymbolSearchResult> searchSymbols(SymbolSearchParams params) {
        String query = params == null || params.query() == null ? "" : params.query().strip();
        if (query.isEmpty()) return invalidParams("symbols/search needs a query.");
        if (query.length() > MAX_SYMBOL_QUERY) {
            return invalidParams(
                    "symbols/search takes at most " + MAX_SYMBOL_QUERY + " characters.");
        }
        int limit = params.limit() == null ? DEFAULT_SYMBOL_LIMIT : params.limit();
        if (limit < 1 || limit > MAX_SYMBOL_LIMIT) {
            return invalidParams(
                    "symbols/search needs a limit from 1 to " + MAX_SYMBOL_LIMIT + ".");
        }
        return tasks.submit(
                "Search symbols",
                null,
                ctx -> withProject(p -> p.searchSymbols(query, limit, ctx::checkCancelled)));
    }

    /** The names that hold a text or match an expression (S2-07). */
    @JsonRequest("search/names")
    public CompletableFuture<SymbolSearchResult> searchNames(SearchNamesParams params) {
        if (params == null) return invalidParams("search/names needs a query.");
        String problem = queryProblem("search/names", params.query());
        if (problem != null) return invalidParams(problem);
        int limit = params.limit() == null ? DEFAULT_NAMES_LIMIT : params.limit();
        if (limit < 1 || limit > MAX_NAMES_LIMIT) {
            return invalidParams("search/names needs a limit from 1 to " + MAX_NAMES_LIMIT + ".");
        }
        TextMatcher matcher;
        try {
            matcher =
                    TextMatcher.compile(
                            params.query(), params.matchCase(), params.wholeWord(), params.regex());
        } catch (PatternSyntaxException e) {
            return invalidRegex(e);
        }
        return tasks.submit(
                "Search names",
                null,
                ctx -> withProject(p -> p.searchNames(matcher, limit, ctx::checkCancelled)));
    }

    /** A slice of a search in the code or the resources (S2-07). */
    @JsonRequest("search/text")
    public CompletableFuture<SearchTextResult> searchText(SearchTextParams params) {
        if (params == null) return invalidParams("search/text needs a query.");
        String problem = queryProblem("search/text", params.query());
        if (problem != null) return invalidParams(problem);
        boolean resources = SearchTextParams.RESOURCES.equals(params.scope());
        if (!resources && !SearchTextParams.CODE.equals(params.scope())) {
            return invalidParams("search/text needs a scope: code or resources.");
        }
        int from = params.from();
        int to = params.to();
        if (from < 0 || to <= from || to - from > MAX_SEARCH_SLICE) {
            return invalidParams(
                    "search/text needs 0 <= from < to, at most " + MAX_SEARCH_SLICE + " apart.");
        }
        TextMatcher matcher;
        try {
            matcher =
                    TextMatcher.compile(
                            params.query(), params.matchCase(), params.wholeWord(), params.regex());
        } catch (PatternSyntaxException e) {
            return invalidRegex(e);
        }
        return tasks.submit(
                "Search text",
                null,
                searchers,
                ctx ->
                        withProject(p ->
                                p.searchText(matcher, resources, from, to, ctx::checkCancelled)));
    }

    /** What is wrong with a search's query, or null. Not stripped: spaces are searched too. */
    private static String queryProblem(String method, String query) {
        if (query == null || query.isBlank()) return method + " needs a query.";
        if (query.indexOf('\n') >= 0 || query.indexOf('\r') >= 0) {
            return method + " searches within a line: the query cannot hold a line break.";
        }
        if (query.length() > MAX_SEARCH_QUERY) {
            return method + " takes at most " + MAX_SEARCH_QUERY + " characters.";
        }
        return null;
    }

    /** The first line of what is wrong, without the pattern and its caret. */
    private static <T> CompletableFuture<T> invalidRegex(PatternSyntaxException e) {
        return invalidParams(
                "Not a valid regular expression: " + e.getMessage().lines().findFirst().orElse(""));
    }

    @JsonRequest("class/code")
    public CompletableFuture<ClassCodeResult> classCode(ClassCodeParams params) {
        if (params == null || params.classId() == null) {
            return invalidParams("class/code needs a classId.");
        }
        String id = params.classId();
        return tasks.submit(
                "Decompile " + id,
                params.progressToken(),
                decompilers,
                ctx -> withProject(p -> decompile(p, id, params.progressToken() != null, ctx)));
    }

    /**
     * Says how far it is from time to time, from another thread (#263): a class that is quick to
     * come says nothing.
     */
    private ClassCodeResult decompile(
            JadxProject project, String id, boolean tell, Tasks.TaskContext ctx) {
        if (!tell) return project.classCode(id);
        try (var watch = project.watch(id)) {
            var told = new AtomicInteger(-1);
            var telling =
                    teller.scheduleWithFixedDelay(
                            () -> {
                                try {
                                    tell(ctx, told, watch.whole());
                                } catch (RuntimeException e) {
                                    // jadx is at work in what is read: the next time will do.
                                    log.warn("How far {} is, not known: {}", id, e.toString());
                                }
                            },
                            FIRST_TOLD_MS,
                            TELL_EVERY_MS,
                            TimeUnit.MILLISECONDS);
            try {
                return project.classCode(id);
            } finally {
                telling.cancel(false);
            }
        }
    }

    /**
     * Whole numbers, each once, and never back; 100 is for when it is over, which is said apart.
     */
    private static void tell(Tasks.TaskContext ctx, AtomicInteger told, double whole) {
        int percentage = (int) Math.clamp(whole * 100, 0, 99);
        if (percentage <= told.get()) return;
        told.set(percentage);
        ctx.report(null, percentage);
    }

    /**
     * The smali of a class (S2-09). Nothing is decompiled, so it is quick and runs on the shared
     * workers, never behind the decompiles: the smali is how to read a class whose Java is slow or
     * never comes (jadx cannot stop a decompile, and the user may have left several running).
     */
    @JsonRequest("class/smali")
    public CompletableFuture<ClassCodeResult> classSmali(ClassCodeParams params) {
        if (params == null || params.classId() == null) {
            return invalidParams("class/smali needs a classId.");
        }
        String id = params.classId();
        return tasks.submit("Disassemble " + id, null, ctx -> withProject(p -> p.classSmali(id)));
    }

    /**
     * The flow graph of a method (S2-16). With its Java it may decompile the class, so it runs with
     * {@code class/code}; with its smali, like {@code class/smali}, it does not wait behind them.
     */
    @JsonRequest("method/cfg")
    public CompletableFuture<MethodCfgResult> methodCfg(MethodCfgParams params) {
        if (params == null || params.methodId() == null) {
            return invalidParams("method/cfg needs a methodId.");
        }
        String id = params.methodId();
        String view = params.view();
        boolean java = TracePlaceResult.JAVA.equals(view);
        if (!java && !TracePlaceResult.SMALI.equals(view)) {
            return invalidParams("method/cfg needs a view: java or smali.");
        }
        Tasks.Task<MethodCfgResult> task =
                ctx -> withProject(p -> p.methodCfg(id, view, ctx::checkCancelled));
        String title = "Flow of " + id;
        return java
                ? tasks.submit(title, null, decompilers, task)
                : tasks.submit(title, null, task);
    }

    /** The most anchors or ids of one request (S3-05): the notes a project holds. */
    static final int MAX_NOTES = 10_000;

    /**
     * What a note written on a line is tied to (S3-05). The Java view may decompile the class, so
     * it runs with {@code class/code}; the smali does not wait behind them.
     */
    @JsonRequest("note/anchor")
    public CompletableFuture<NoteAnchor> noteAnchor(NoteAnchorParams params) {
        if (params == null || params.classId() == null || params.position() < 0) {
            return invalidParams("note/anchor needs a classId and a position.");
        }
        String id = params.classId();
        String view = params.view();
        if (!isView(view)) return invalidParams("note/anchor needs a view: java or smali.");
        Tasks.Task<NoteAnchor> task =
                ctx ->
                        withProject(p ->
                                p.noteAnchor(id, view, params.position(), ctx::checkCancelled));
        return onView(view, "Note on " + id, task);
    }

    /** Where the code of a class shows what notes are tied to; like {@code note/anchor}. */
    @JsonRequest("note/places")
    public CompletableFuture<NotePlacesResult> notePlaces(NotePlacesParams params) {
        if (params == null || params.classId() == null || params.anchors() == null) {
            return invalidParams("note/places needs a classId and anchors.");
        }
        String id = params.classId();
        String view = params.view();
        List<NoteAnchor> anchors = params.anchors();
        if (!isView(view)) return invalidParams("note/places needs a view: java or smali.");
        if (anchors.size() > MAX_NOTES
                || anchors.stream()
                        .anyMatch(a ->
                                a == null
                                        || a.node() == null
                                        || a.offset() != null && a.offset() < 0)) {
            return invalidParams("note/places takes at most " + MAX_NOTES + " anchors.");
        }
        Tasks.Task<NotePlacesResult> task =
                ctx ->
                        withProject(p ->
                                new NotePlacesResult(
                                        p.notePlaces(id, view, anchors, ctx::checkCancelled)));
        return onView(view, "Notes of " + id, task);
    }

    /** The names of some classes, methods and fields. Nothing is decompiled. */
    @JsonRequest("node/describe")
    public CompletableFuture<NodeDescribeResult> describe(NodeDescribeParams params) {
        if (params == null
                || params.ids() == null
                || params.ids().size() > MAX_NOTES
                || params.ids().stream().anyMatch(java.util.Objects::isNull)) {
            return invalidParams("node/describe takes at most " + MAX_NOTES + " ids.");
        }
        List<String> ids = params.ids();
        return tasks.submit(
                "Describe",
                null,
                ctx ->
                        withProject(
                                p -> new NodeDescribeResult(p.describe(ids, ctx::checkCancelled))));
    }

    /** Longer than any id the APK can give; only guards against a runaway request. */
    static final int MAX_NODE_ID = 70_000;

    /** Gives a symbol another name, or its old one back (S3-01). */
    @JsonRequest("node/rename")
    public CompletableFuture<NodeRenameResult> rename(NodeRenameParams params) {
        if (params == null || params.nodeId() == null || params.nodeId().length() > MAX_NODE_ID) {
            return invalidParams("node/rename needs a nodeId.");
        }
        String id = params.nodeId();
        String name = params.name();
        var answer = new RenameAnswer();
        answer.follow(
                tasks.submit(
                        "Rename " + id,
                        null,
                        renamer,
                        ctx ->
                                withProject(p ->
                                        p.rename(id, name, ctx::checkCancelled, answer::begin))));
        slow.add(answer);
        answer.whenComplete((r, e) -> slow.remove(answer));
        return answer;
    }

    /**
     * The answer to a rename, which can be cancelled only until it begins to change names: one that
     * is done is said to be, or the app would go on with the old name (#195).
     */
    static final class RenameAnswer extends CompletableFuture<NodeRenameResult> {
        private enum Step {
            WAITING,
            BEGUN,
            CANCELLED
        }

        private final AtomicReference<Step> step = new AtomicReference<>(Step.WAITING);
        private volatile CompletableFuture<NodeRenameResult> task;

        void follow(CompletableFuture<NodeRenameResult> task) {
            this.task = task;
            task.whenComplete((r, e) -> {
                if (e == null) complete(r);
                else completeExceptionally(e);
            });
        }

        void begin() {
            if (!step.compareAndSet(Step.WAITING, Step.BEGUN)) {
                throw new CancellationException("Cancelled while waiting to rename");
            }
        }

        @Override
        public boolean cancel(boolean mayInterruptIfRunning) {
            if (!step.compareAndSet(Step.WAITING, Step.CANCELLED)) return isCancelled();
            CompletableFuture<NodeRenameResult> running = task;
            if (running != null) running.cancel(mayInterruptIfRunning);
            return super.cancel(mayInterruptIfRunning);
        }
    }

    /** All the names the user gave, when a project opens. */
    @JsonRequest("renames/set")
    public CompletableFuture<RenamesSetResult> setRenames(RenamesSetParams params) {
        if (!areRenames(params)) {
            return invalidParams(
                    "renames/set takes at most " + RenamesSetParams.MAX_RENAMES + " renames.");
        }
        List<RenameEntry> renames = params.renames();
        return tasks.submit(
                "Rename",
                null,
                renamer,
                ctx -> withProject(p -> p.setRenames(renames, ctx::checkCancelled)));
    }

    /** Whether some names could be given (S3-13). Nothing changes, and nothing is decompiled. */
    @JsonRequest("renames/check")
    public CompletableFuture<RenamesCheckResult> checkRenames(RenamesSetParams params) {
        if (!areRenames(params)) {
            return invalidParams(
                    "renames/check takes at most " + RenamesSetParams.MAX_RENAMES + " renames.");
        }
        List<RenameEntry> renames = params.renames();
        return tasks.submit(
                "Check names",
                null,
                renamer,
                ctx -> withProject(p -> p.checkRenames(renames, ctx::checkCancelled)));
    }

    private static boolean areRenames(RenamesSetParams params) {
        return params != null
                && params.renames() != null
                && params.renames().size() <= RenamesSetParams.MAX_RENAMES
                && params.renames().stream()
                        .allMatch(r ->
                                r != null && r.node() != null && r.node().length() <= MAX_NODE_ID);
    }

    /** A method as a Frida script names it (S3-06). Nothing is decompiled. */
    @JsonRequest("method/signature")
    public CompletableFuture<MethodSignatureResult> methodSignature(MethodSignatureParams params) {
        if (params == null || params.methodId() == null) {
            return invalidParams("method/signature needs a methodId.");
        }
        String id = params.methodId();
        return tasks.submit(
                "Signature of " + id, null, ctx -> withProject(p -> p.methodSignature(id)));
    }

    private static boolean isView(String view) {
        return TracePlaceResult.JAVA.equals(view) || TracePlaceResult.SMALI.equals(view);
    }

    private <T> CompletableFuture<T> onView(String view, String title, Tasks.Task<T> task) {
        return TracePlaceResult.JAVA.equals(view)
                ? tasks.submit(title, null, decompilers, task)
                : tasks.submit(title, null, task);
    }

    /**
     * The calls of and to the functions of a class (S2-18). It reads what the traces read, so it
     * runs where they do.
     */
    @JsonRequest("class/calls")
    public CompletableFuture<ClassCallsResult> classCalls(ClassCallsParams params) {
        if (params == null || params.classId() == null) {
            return invalidParams("class/calls needs a classId.");
        }
        String id = params.classId();
        CompletableFuture<ClassCallsResult> answer =
                tasks.submit(
                        "Calls in " + id,
                        null,
                        tracer,
                        ctx -> withProject(p -> p.classCalls(id, ctx::checkCancelled)));
        slow.add(answer);
        answer.whenComplete((r, e) -> slow.remove(answer));
        return answer;
    }

    /** The calls around some functions (S2-19), where {@code class/calls} runs. */
    @JsonRequest("method/calls")
    public CompletableFuture<MethodCallsResult> methodCalls(MethodCallsParams params) {
        String wrong = wrong(params);
        if (wrong != null) return invalidParams(wrong);
        boolean callers = MethodCallsParams.CALLERS.equals(params.way());
        List<String> shown = List.copyOf(params.shown());
        String open = params.open();
        int more = params.more();
        CompletableFuture<MethodCallsResult> answer =
                tasks.submit(
                        "Calls around " + (open != null ? open : shown.getFirst()),
                        null,
                        tracer,
                        ctx ->
                                withProject(p ->
                                        p.methodCalls(
                                                shown, open, callers, more, ctx::checkCancelled)));
        slow.add(answer);
        answer.whenComplete((r, e) -> slow.remove(answer));
        return answer;
    }

    private static String wrong(MethodCallsParams params) {
        if (params == null || params.shown() == null || params.shown().isEmpty()) {
            return "method/calls needs the functions on screen.";
        }
        if (params.shown().size() > JadxProject.MAX_SHOWN_CALLS
                || params.shown().stream().anyMatch(Objects::isNull)) {
            return "method/calls takes up to " + JadxProject.MAX_SHOWN_CALLS + " ids.";
        }
        if (params.open() == null) return null;
        if (!params.shown().contains(params.open())) {
            return "What method/calls opens is one of the functions on screen.";
        }
        if (!MethodCallsParams.CALLERS.equals(params.way())
                && !MethodCallsParams.CALLEES.equals(params.way())) {
            return "method/calls opens callers or callees.";
        }
        if (params.more() < 1 || params.more() > JadxProject.MAX_MORE_CALLS) {
            return "method/calls adds 1 to " + JadxProject.MAX_MORE_CALLS + " functions.";
        }
        return null;
    }

    /**
     * A file of the APK's resources (S2-10). Nothing is decompiled: it runs on the shared workers.
     */
    @JsonRequest("resource/content")
    public CompletableFuture<ResourceContentResult> resourceContent(ResourceContentParams params) {
        if (params == null || params.nodeId() == null || !NodeIds.isResource(params.nodeId())) {
            return invalidParams("resource/content needs the id of a resource file (res:…).");
        }
        String id = params.nodeId();
        return tasks.submit("Read " + id, null, ctx -> withProject(p -> p.resourceContent(id)));
    }

    /**
     * The strings of one language (S2-11), a slice at a time. Nothing is decompiled: it runs on the
     * shared workers.
     */
    @JsonRequest("resource/strings")
    public CompletableFuture<ResourceStringsResult> strings(ResourceStringsParams params) {
        if (params == null || params.locale() == null || params.from() < 0) {
            return invalidParams("resource/strings needs a locale and a row to start from.");
        }
        String locale = params.locale();
        int from = params.from();
        CompletableFuture<ResourceStringsResult> answer =
                tasks.submit(
                        "Strings",
                        null,
                        ctx -> withProject(p -> p.strings(locale, from, ctx::checkCancelled)));
        slow.add(answer);
        answer.whenComplete((r, e) -> slow.remove(answer));
        return answer;
    }

    /** What the Manifest says of the APK (S2-14). Nothing is decompiled: on the shared workers. */
    @JsonRequest("apk/summary")
    public CompletableFuture<ApkSummaryResult> summary() {
        CompletableFuture<ApkSummaryResult> answer =
                tasks.submit(
                        "Summary", null, ctx -> withProject(p -> p.summary(ctx::checkCancelled)));
        slow.add(answer);
        answer.whenComplete((r, e) -> slow.remove(answer));
        return answer;
    }

    /**
     * The functions and strings of a Hermes bytecode file (S3-14), a slice at a time. Nothing is
     * decompiled: it runs on the shared workers.
     */
    @JsonRequest("hermes/content")
    public CompletableFuture<HermesContentResult> hermes(HermesContentParams params) {
        if (params == null
                || params.nodeId() == null
                || !NodeIds.isResource(params.nodeId())
                || params.from() < 0) {
            return invalidParams("hermes/content needs a resource file (res:…) and a row.");
        }
        String id = params.nodeId();
        int from = params.from();
        CompletableFuture<HermesContentResult> answer =
                tasks.submit(
                        "Hermes " + id,
                        null,
                        ctx -> withProject(p -> p.hermes(id, from, ctx::checkCancelled)));
        slow.add(answer);
        answer.whenComplete((r, e) -> slow.remove(answer));
        return answer;
    }

    /**
     * The classes that use a class, a method or a field (S2-04). Quick: jadx knows them from
     * loading, so it runs on the shared workers.
     */
    @JsonRequest("node/usages")
    public CompletableFuture<UsagesResult> usages(UsagesParams params) {
        if (params == null || params.nodeId() == null) {
            return invalidParams("node/usages needs a nodeId.");
        }
        String id = params.nodeId();
        boolean everywhere = Boolean.TRUE.equals(params.everywhere());
        return tasks.submit(
                "Usages of " + id, null, ctx -> withProject(p -> p.usages(id, everywhere)));
    }

    /**
     * Where a symbol is used in one class. It decompiles the class, so it runs with {@code
     * class/code} on the decompilers. The app asks class by class and cancels what it no longer
     * needs; a cancelled one that has not started never runs.
     */
    @JsonRequest("node/usagesIn")
    public CompletableFuture<UsagesInResult> usagesIn(UsagesInParams params) {
        if (params == null || params.nodeId() == null || params.classId() == null) {
            return invalidParams("node/usagesIn needs a nodeId and a classId.");
        }
        String id = params.nodeId();
        String classId = params.classId();
        return tasks.submit(
                "Usages of " + id + " in " + classId,
                null,
                decompilers,
                ctx -> withProject(p -> p.usagesIn(id, classId, ctx::checkCancelled)));
    }

    /** Follows a value through the functions of the project (S3-16): the first slice. */
    @JsonRequest("trace/start")
    public CompletableFuture<TraceResult> startTrace(TraceStartParams params) {
        if (params == null || params.classId() == null) {
            return invalidParams("trace/start needs a classId.");
        }
        if (params.start() < 0) return invalidParams("trace/start needs a place in the code.");
        int limit = params.limit() == null ? DEFAULT_TRACE_LIMIT : params.limit();
        if (limit < 1 || limit > MAX_TRACE_LIMIT) {
            return invalidParams("trace/start needs a limit from 1 to " + MAX_TRACE_LIMIT + ".");
        }
        return tasks.submit(
                "Trace a value of " + params.classId(),
                null,
                tracer,
                ctx ->
                        withProject(p ->
                                p.startTrace(
                                        params.classId(),
                                        params.nodeId(),
                                        params.start(),
                                        limit,
                                        ctx::checkCancelled)));
    }

    /** The next slice of a trace. A cancelled one can be asked for again: nothing is lost. */
    @JsonRequest("trace/more")
    public CompletableFuture<TraceResult> continueTrace(TraceParams params) {
        if (params == null) return invalidParams("trace/more needs a trace.");
        return tasks.submit(
                "Trace " + params.trace(),
                null,
                tracer,
                ctx -> withProject(p -> p.continueTrace(params.trace(), ctx::checkCancelled)));
    }

    /**
     * Follows what a trace left out for lack of room, from one node or from all (S3-18): the first
     * slice; {@code trace/more} goes on.
     */
    @JsonRequest("trace/expand")
    public CompletableFuture<TraceResult> expandTrace(TraceExpandParams params) {
        if (params == null) return invalidParams("trace/expand needs a trace.");
        int more = params.more() == null ? DEFAULT_TRACE_LIMIT : params.more();
        if (more < 1 || more > MAX_TRACE_LIMIT) {
            return invalidParams("trace/expand takes from 1 to " + MAX_TRACE_LIMIT + " more.");
        }
        return tasks.submit(
                "Expand trace " + params.trace(),
                null,
                tracer,
                ctx ->
                        withProject(p ->
                                p.expandTrace(
                                        params.trace(),
                                        params.nodeId(),
                                        more,
                                        MAX_TRACE_LIMIT,
                                        ctx::checkCancelled)));
    }

    @JsonRequest("trace/close")
    public CompletableFuture<Void> closeTrace(TraceParams params) {
        if (params == null) return invalidParams("trace/close needs a trace.");
        return tasks.submit(
                "Close trace " + params.trace(),
                null,
                tracer,
                ctx ->
                        withProject(p -> {
                            p.closeTrace(params.trace());
                            return null;
                        }));
    }

    /** Where the code shows a place of a trace. It may decompile a class: with the others. */
    @JsonRequest("trace/place")
    public CompletableFuture<TracePlaceResult> tracePlace(TracePoint params) {
        if (params == null || params.methodId() == null) {
            return invalidParams("trace/place needs a methodId and an offset.");
        }
        return tasks.submit(
                "Place in " + params.methodId(),
                null,
                decompilers,
                ctx -> withProject(p -> p.tracePlace(params)));
    }

    private OpenProjectResult openNow(
            Path path,
            JadxOptions jadx,
            Path cacheDir,
            Tasks.TaskContext ctx,
            AtomicReference<JadxProject> installed)
            throws InterruptedException {
        long start = System.nanoTime();
        JadxProject project;
        FileFacts facts;
        try {
            ctx.report(OpenPhase.READING, null);
            facts = FileFacts.read(path, ctx);
            install(null, ctx);
            var onDisk = cacheDir == null ? null : new JadxProject.OnDisk(cacheDir, facts.sha256());
            project =
                    JadxProject.open(List.of(path), options.with(jadx).with(onDisk), listener(ctx));
        } catch (InputException e) {
            throw Lifecycle.error(ErrorCodes.INPUT_UNREADABLE, e.getMessage());
        }
        try {
            installed.set(project);
            install(project, ctx);
            long millis = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
            var summary =
                    new ProjectSummary(
                            facts.name(),
                            facts.sizeBytes(),
                            facts.sha256(),
                            project.classCount(),
                            millis,
                            JadxProject.jadxVersion(),
                            project.reactNative(),
                            project.leftOut());
            var result = new OpenProjectResult(summary, project.roots());
            ctx.checkCancelled(); // last chance before answering
            log.info("Opened {}: {} classes in {} ms", facts.name(), project.classCount(), millis);
            return result;
        } catch (Throwable e) {
            discard(project);
            throw e;
        }
    }

    /**
     * Makes {@code project} the current one and closes the previous project, unless a request goes
     * on using that one: jadx cannot stop a class halfway, and some take minutes or never end.
     */
    private void install(JadxProject project, Tasks.TaskContext ctx) throws InterruptedException {
        // Their answer is of the old project, and one may go through all its code.
        slow.forEach(c -> c.cancel(true));
        JadxProject old;
        long until = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(BUSY_WAIT_MS);
        leaving = true;
        try {
            while (!lock.writeLock().tryLock(WAIT_SLICE_MS, TimeUnit.MILLISECONDS)) {
                ctx.checkCancelled();
                if (System.nanoTime() - until >= 0) {
                    throw Lifecycle.error(
                            ErrorCodes.PROJECT_BUSY,
                            "A class of the open APK is still decompiling.");
                }
            }
        } finally {
            leaving = false; // with the lock, or with the project of before still open
        }
        try {
            old = current;
            current = project;
        } finally {
            lock.writeLock().unlock();
        }
        // Nobody can reach the old project any more: close it outside the lock.
        if (old != null && old != project) old.close();
    }

    /** Closes a project that must not stay open, and forgets it if it is still the current one. */
    private void discard(JadxProject project) {
        if (project == null) return;
        lock.writeLock().lock();
        try {
            if (current == project) current = null;
        } finally {
            lock.writeLock().unlock();
        }
        project.close();
    }

    private void cancelPendingOpen() {
        CompletableFuture<?> pending = pendingOpen;
        if (pending != null) pending.cancel(true);
        CompletableFuture<?> index = indexing;
        if (index != null) index.cancel(true);
    }

    /** Runs {@code use} with the current project, which stays open until it returns. */
    <T> T withProject(Function<JadxProject, T> use) {
        lock.readLock().lock();
        try {
            JadxProject p = leaving ? null : current;
            if (p == null) throw Lifecycle.error(ErrorCodes.PROJECT_NOT_OPEN, "No APK is open.");
            return use.apply(p);
        } catch (UnknownNodeException e) {
            throw Lifecycle.error(ErrorCodes.NODE_NOT_FOUND, e.getMessage());
        } catch (NoCodeException e) {
            throw Lifecycle.error(ErrorCodes.NO_CODE, e.getMessage());
        } catch (HermesFormatException e) {
            throw Lifecycle.error(ErrorCodes.INPUT_UNREADABLE, e.getMessage());
        } catch (UnknownTraceException e) {
            throw Lifecycle.error(ErrorCodes.TRACE_NOT_FOUND, e.getMessage());
        } finally {
            lock.readLock().unlock();
        }
    }

    private static OpenListener listener(Tasks.TaskContext ctx) {
        var told = new AtomicInteger(-1);
        return new OpenListener() {
            @Override
            public void phase(String phase) {
                ctx.report(phase, null);
            }

            @Override
            public void progress(double whole) {
                tell(ctx, told, whole);
            }

            @Override
            public void checkCancelled() {
                ctx.checkCancelled();
            }
        };
    }

    private static <T> CompletableFuture<T> invalidParams(String message) {
        return CompletableFuture.failedFuture(Lifecycle.error(ErrorCodes.INVALID_PARAMS, message));
    }
}
