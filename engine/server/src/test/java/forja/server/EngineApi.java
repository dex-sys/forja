package forja.server;

import forja.protocol.InitializeParams;
import forja.protocol.InitializeResult;
import java.util.concurrent.CompletableFuture;
import org.eclipse.lsp4j.jsonrpc.services.JsonNotification;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;

/** The engine as seen from a test client. */
public interface EngineApi {
    @JsonRequest
    CompletableFuture<InitializeResult> initialize(InitializeParams params);

    @JsonRequest
    CompletableFuture<Object> shutdown();

    @JsonNotification
    void exit();

    @JsonRequest("test/count")
    CompletableFuture<Integer> count(TestService.CountParams params);

    @JsonRequest("test/overflow")
    CompletableFuture<Object> overflow();

    @JsonRequest("test/fail")
    CompletableFuture<Object> fail();
}
