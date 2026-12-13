package forja.server;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.ClassCodeParams;
import forja.protocol.ClassCodeResult;
import forja.protocol.ErrorCodes;
import forja.protocol.OpenPhase;
import forja.protocol.OpenProjectParams;
import forja.protocol.OpenProjectResult;
import forja.protocol.ProjectSummary;
import forja.protocol.TreeChildrenParams;
import forja.protocol.TreeChildrenResult;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The open project: {@code project/open}, {@code project/close}, {@code tree/children} and {@code
 * class/code}. One project at a time.
 */
public final class ProjectService {

    private static final Logger log = LoggerFactory.getLogger(ProjectService.class);

    private final Tasks tasks;
    private final JadxProject.Options options;
    private final Object openLock = new Object();
    private volatile JadxProject current;

    public ProjectService(Tasks tasks, JadxProject.Options options) {
        this.tasks = tasks;
        this.options = options;
    }

    /**
     * Opens an APK, replacing the open project. The previous one is closed before loading, even if
     * the new one then fails: two big APKs may not fit in memory at once.
     */
    @JsonRequest("project/open")
    public CompletableFuture<OpenProjectResult> open(OpenProjectParams params) {
        Path path;
        try {
            path = Path.of(params == null || params.path() == null ? "" : params.path());
        } catch (InvalidPathException e) {
            return invalidParams("project/open needs a valid path: " + e.getMessage());
        }
        if (!path.isAbsolute()) return invalidParams("project/open needs an absolute path.");

        String title = "Open " + path.getFileName();
        return tasks.submit(title, params.progressToken(), ctx -> openNow(path, ctx));
    }

    @JsonRequest("project/close")
    public CompletableFuture<Object> close() {
        return tasks.submit(
                "Close project",
                null,
                ctx -> {
                    synchronized (openLock) {
                        closeCurrent();
                    }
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
                ctx -> {
                    JadxProject p = requireProject();
                    return new TreeChildrenResult(
                            id == null ? p.roots() : known(() -> p.children(id)));
                });
    }

    @JsonRequest("class/code")
    public CompletableFuture<ClassCodeResult> classCode(ClassCodeParams params) {
        if (params == null || params.classId() == null) {
            return invalidParams("class/code needs a classId.");
        }
        String id = params.classId();
        return tasks.submit(
                "Decompile " + id, null, ctx -> known(() -> requireProject().classCode(id)));
    }

    private OpenProjectResult openNow(Path path, Tasks.TaskContext ctx) {
        synchronized (openLock) {
            long start = System.nanoTime();
            try {
                ctx.report(OpenPhase.READING, null);
                FileFacts facts = FileFacts.read(path, ctx);
                closeCurrent();
                JadxProject project = JadxProject.open(List.of(path), options, listener(ctx));
                current = project;
                long millis = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
                log.info(
                        "Opened {}: {} classes in {} ms",
                        facts.name(),
                        project.classCount(),
                        millis);
                var summary =
                        new ProjectSummary(
                                facts.name(),
                                facts.sizeBytes(),
                                facts.sha256(),
                                project.classCount(),
                                millis,
                                JadxProject.jadxVersion());
                return new OpenProjectResult(summary, project.roots());
            } catch (InputException e) {
                throw Lifecycle.error(ErrorCodes.INPUT_UNREADABLE, e.getMessage());
            }
        }
    }

    private static OpenListener listener(Tasks.TaskContext ctx) {
        return new OpenListener() {
            @Override
            public void phase(String phase) {
                ctx.report(phase, null);
            }

            @Override
            public void checkCancelled() {
                ctx.checkCancelled();
            }
        };
    }

    private void closeCurrent() {
        JadxProject old = current;
        current = null;
        if (old != null) old.close();
    }

    private JadxProject requireProject() {
        JadxProject p = current;
        if (p == null) throw Lifecycle.error(ErrorCodes.PROJECT_NOT_OPEN, "No APK is open.");
        return p;
    }

    private interface Lookup<T> {
        T get();
    }

    private static <T> T known(Lookup<T> lookup) {
        try {
            return lookup.get();
        } catch (UnknownNodeException e) {
            throw Lifecycle.error(ErrorCodes.NODE_NOT_FOUND, e.getMessage());
        }
    }

    private static <T> CompletableFuture<T> invalidParams(String message) {
        return CompletableFuture.failedFuture(Lifecycle.error(ErrorCodes.INVALID_PARAMS, message));
    }
}
