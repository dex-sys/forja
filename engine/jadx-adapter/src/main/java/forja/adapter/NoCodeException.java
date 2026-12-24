package forja.adapter;

/** A method with no bytecode to show: abstract, native, or broken. */
public final class NoCodeException extends RuntimeException {
    private static final long serialVersionUID = 1L;

    public NoCodeException(String message) {
        super(message);
    }
}
