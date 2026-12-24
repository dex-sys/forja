package forja.adapter;

/** A file with Hermes's magic number that cannot be read: the message says why. */
public final class HermesFormatException extends RuntimeException {
    private static final long serialVersionUID = 1L;

    public HermesFormatException(String message) {
        super(message);
    }
}
