package forja.server;

import forja.protocol.ErrorCodes;
import forja.protocol.ProgressParams;
import forja.protocol.WorkDoneProgress;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import org.eclipse.lsp4j.jsonrpc.CancelChecker;
import org.eclipse.lsp4j.jsonrpc.CompletableFutures;
import org.eclipse.lsp4j.jsonrpc.ResponseErrorException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The single path for every request that does real work.
 *
 * <ul>
 *   <li>Checks the lifecycle before starting.
 *   <li>Runs the task on the worker pool, never on the thread that reads stdin.
 *   <li>Cancellation: lsp4j cancels the future on {@code $/cancelRequest} and answers {@code
 *       RequestCancelled}; the task notices at its next {@link TaskContext#checkCancelled()}.
 *   <li>Progress: if the request carries a {@code progressToken}, emits {@code $/progress} with
 *       {@code begin}, {@code report} and {@code end}.
 *   <li>Errors: unexpected ones are logged to stderr and returned as {@code INTERNAL_ERROR} with a
 *       readable message.
 * </ul>
 */
public final class Tasks {

    private static final Logger log = LoggerFactory.getLogger(Tasks.class);

    /** The work behind a request. */
    @FunctionalInterface
    public interface Task<T> {
        T run(TaskContext ctx) throws Exception;
    }

    /** What a task can do while it runs. */
    public interface TaskContext {
        /** Throws {@link CancellationException} if the app cancelled the request. */
        void checkCancelled();

        /** Reports progress; a no-op when the request has no {@code progressToken}. */
        void report(String message, Integer percentage);
    }

    private final Lifecycle lifecycle;
    private final Executor workers;
    private final Set<CompletableFuture<?>> running = ConcurrentHashMap.newKeySet();
    private volatile ForjaClient client;

    public Tasks(Lifecycle lifecycle, Executor workers) {
        this.lifecycle = lifecycle;
        this.workers = workers;
    }

    void connect(ForjaClient client) {
        this.client = client;
    }

    /**
     * Runs {@code task} in the background.
     *
     * @param title task name for progress and logs
     * @param progressToken the app's token for {@code $/progress}, or {@code null}
     */
    public <T> CompletableFuture<T> submit(String title, String progressToken, Task<T> task) {
        return submit(title, progressToken, workers, task);
    }

    /** As {@link #submit(String, String, Task)}, on {@code executor} instead of the pool. */
    public <T> CompletableFuture<T> submit(
            String title, String progressToken, Executor executor, Task<T> task) {
        try {
            lifecycle.requireReady();
        } catch (ResponseErrorException e) {
            return CompletableFuture.failedFuture(e);
        }
        CompletableFuture<T> future =
                CompletableFutures.computeAsync(
                        executor, cancel -> execute(title, progressToken, task, cancel));
        running.add(future);
        future.whenComplete((r, e) -> running.remove(future));
        // Register first, then check again: a shutdown that ran cancelAll() between the first
        // check and add() would otherwise miss this task.
        if (lifecycle.state() != Lifecycle.State.READY) future.cancel(true);
        return future;
    }

    /** Cancels every running task (on shutdown). */
    void cancelAll() {
        running.forEach(f -> f.cancel(true));
    }

    private <T> T execute(String title, String token, Task<T> task, CancelChecker cancel) {
        var ctx = new Context(token, cancel);
        ctx.send(WorkDoneProgress.begin(title));
        String outcome = "cancelled";
        try {
            cancel.checkCanceled();
            T result = task.run(ctx);
            outcome = "done";
            return result;
        } catch (CancellationException | ResponseErrorException e) {
            if (e instanceof ResponseErrorException) outcome = "failed";
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new CancellationException(title + " interrupted");
        } catch (Throwable e) {
            // Errors too: StackOverflowError is common when decompiling deeply nested code.
            outcome = "failed";
            log.error("Unexpected failure in task '{}'", title, e);
            if (e instanceof VirtualMachineError && !(e instanceof StackOverflowError)) {
                throw (VirtualMachineError) e; // OutOfMemoryError and friends: not recoverable
            }
            throw Lifecycle.error(
                    ErrorCodes.INTERNAL_ERROR,
                    "Internal engine error in '" + title + "': " + describe(e));
        } finally {
            ctx.send(WorkDoneProgress.end(outcome));
        }
    }

    private static String describe(Throwable e) {
        String msg = e.getMessage();
        return msg == null || msg.isBlank() ? e.getClass().getSimpleName() : msg;
    }

    private final class Context implements TaskContext {
        private final String token;
        private final CancelChecker cancel;

        Context(String token, CancelChecker cancel) {
            this.token = token;
            this.cancel = cancel;
        }

        @Override
        public void checkCancelled() {
            cancel.checkCanceled();
        }

        @Override
        public void report(String message, Integer percentage) {
            send(WorkDoneProgress.report(message, percentage));
        }

        void send(WorkDoneProgress value) {
            ForjaClient c = client;
            if (token != null && c != null) c.progress(new ProgressParams(token, value));
        }
    }
}
