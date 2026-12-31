package forja.adapter;

/** Callbacks while a project opens. */
public interface OpenListener {
    /** A new phase starts; {@code phase} is a {@link forja.protocol.OpenPhase} code. */
    void phase(String phase);

    /** How far it is, from 0 to 1; it may come many times, and never goes back. */
    default void progress(double whole) {}

    /** Throws {@link java.util.concurrent.CancellationException} if the open was cancelled. */
    void checkCancelled();

    OpenListener NONE =
            new OpenListener() {
                @Override
                public void phase(String phase) {}

                @Override
                public void checkCancelled() {}
            };
}
