package forja.server;

import forja.protocol.Methods;
import forja.protocol.ProgressParams;
import org.eclipse.lsp4j.jsonrpc.services.JsonNotification;

/** What the engine may send to the app unprompted. */
public interface ForjaClient {

    @JsonNotification(Methods.PROGRESS)
    void progress(ProgressParams params);
}
