package forja.adapter;

/** The value to trace is not in the bytecode where the code shows it, or the trace is gone. */
public final class UnknownTraceException extends RuntimeException {
    private static final long serialVersionUID = 1L;

    public UnknownTraceException(String message) {
        super(message);
    }
}
