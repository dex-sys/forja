package forja.server;

import java.io.PrintStream;

/**
 * Starts the real engine plus a thread that prints to {@code System.out} as soon as {@link Main}
 * redirects it, like a careless library would. Used by {@link EngineProcessTest}.
 */
public final class StdoutNoiseMain {
    private StdoutNoiseMain() {}

    static final String NOISE = "noise-from-system-out";

    public static void main(String[] args) throws Exception {
        PrintStream original = System.out;
        var noisy =
                new Thread(
                        () -> {
                            while (System.out == original) Thread.onSpinWait();
                            System.out.println(NOISE);
                            System.out.flush();
                        },
                        "noise");
        noisy.setDaemon(true);
        noisy.start();
        Main.main(args);
    }
}
