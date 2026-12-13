package forja.adapter;

/** Callbacks while a project opens. */
public interface OpenListener {
    /** A new phase starts; {@code phase} is a {@link forja.protocol.OpenPhase} code. */
    void phase(String phase);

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
