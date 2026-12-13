package forja.server;

import forja.protocol.ErrorCodes;
import java.util.concurrent.atomic.AtomicReference;
import org.eclipse.lsp4j.jsonrpc.ResponseErrorException;
import org.eclipse.lsp4j.jsonrpc.messages.ResponseError;

/**
 * Session state, {@code CREATED → READY → SHUTTING_DOWN}, with LSP semantics.
 *
 * <p>Every request other than {@code initialize} requires {@code READY}. After {@code shutdown}
 * only {@code exit} is accepted, and the process exits with 0; without a prior {@code shutdown} it
 * exits with 1.
 */
public final class Lifecycle {

    public enum State {
        CREATED,
        READY,
        SHUTTING_DOWN
    }

    private final AtomicReference<State> state = new AtomicReference<>(State.CREATED);

    public State state() {
        return state.get();
    }

    /** Moves to {@code READY}; {@code false} if the state was no longer {@code CREATED}. */
    boolean markReady() {
        return state.compareAndSet(State.CREATED, State.READY);
    }

    /** Moves from {@code READY} to {@code SHUTTING_DOWN}. */
    void markShuttingDown() {
        requireReady();
        state.set(State.SHUTTING_DOWN);
    }

    /**
     * Throws the matching JSON-RPC error unless the session is ready.
     *
     * @throws ResponseErrorException with {@code SERVER_NOT_INITIALIZED} or {@code INVALID_REQUEST}
     */
    public void requireReady() {
        switch (state.get()) {
            case READY -> {}
            case CREATED ->
                    throw error(
                            ErrorCodes.SERVER_NOT_INITIALIZED,
                            "The engine has not been initialized yet.");
            case SHUTTING_DOWN ->
                    throw error(
                            ErrorCodes.INVALID_REQUEST,
                            "The engine is shutting down and accepts no more requests.");
        }
    }

    /** Process exit code: 0 after {@code shutdown}, 1 otherwise. */
    public int exitCode() {
        return state.get() == State.SHUTTING_DOWN ? 0 : 1;
    }

    static ResponseErrorException error(int code, String message) {
        return new ResponseErrorException(new ResponseError(code, message, null));
    }
}
