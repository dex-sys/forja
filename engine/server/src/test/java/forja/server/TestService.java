package forja.server;

import java.util.concurrent.CompletableFuture;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;

/** Test-only service that exercises {@link Tasks}: progress, cancellation and failures. */
public final class TestService {

    /** {@code steps} steps of {@code delayMs} each, reporting progress after every step. */
    public record CountParams(int steps, long delayMs, String progressToken) {}

    private final Tasks tasks;

    public TestService(Tasks tasks) {
        this.tasks = tasks;
    }

    @JsonRequest("test/count")
    public CompletableFuture<Integer> count(CountParams p) {
        return tasks.submit(
                "Counting",
                p.progressToken(),
                ctx -> {
                    for (int i = 1; i <= p.steps(); i++) {
                        ctx.checkCancelled();
                        Thread.sleep(p.delayMs());
                        ctx.report("step " + i, i * 100 / p.steps());
                    }
                    return p.steps();
                });
    }

    @JsonRequest("test/overflow")
    public CompletableFuture<Object> overflow() {
        return tasks.submit("Recursing", "tok-o", ctx -> recurse(0));
    }

    private static Object recurse(int depth) {
        return depth < 0 ? null : recurse(depth + 1);
    }

    @JsonRequest("test/fail")
    public CompletableFuture<Object> fail() {
        return tasks.submit(
                "Failing",
                null,
                ctx -> {
                    throw new IllegalStateException("boom");
                });
    }
}
