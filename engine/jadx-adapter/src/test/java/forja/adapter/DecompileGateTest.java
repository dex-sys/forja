package forja.adapter;

import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** A sweep does not freeze the search while one class takes for ever. */
@Timeout(30)
class DecompileGateTest {

    private static final int EVERY = 100;

    private final AtomicInteger sweeps = new AtomicInteger();
    private final DecompileGate gate = new DecompileGate(EVERY, sweeps::incrementAndGet);
    private final CountDownLatch done = new CountDownLatch(1);
    private Thread slow;

    /** A class that takes for ever: it holds the read side until {@code done}. */
    @BeforeEach
    void decompileForEver() throws InterruptedException {
        var reading = new CountDownLatch(1);
        slow =
                new Thread(() ->
                        gate.reading(() -> {
                            reading.countDown();
                            try {
                                done.await();
                            } catch (InterruptedException e) {
                                Thread.currentThread().interrupt();
                            }
                            return null;
                        }));
        slow.setDaemon(true);
        slow.start();
        assertThat(reading.await(5, SECONDS)).isTrue();
    }

    @AfterEach
    void finish() throws InterruptedException {
        done.countDown();
        slow.join(5_000);
    }

    private void decompiled(int classes) {
        for (int i = 0; i < classes; i++) gate.decompiled();
    }

    /** Whether a sweep that is due returns by itself; if not, it is cancelled. */
    private boolean goesOn() throws Exception {
        var cancel = new AtomicBoolean();
        var sweep =
                CompletableFuture.runAsync(() ->
                        gate.sweepIfDue(() -> {
                            if (cancel.get()) throw new CancellationException();
                        }));
        try {
            sweep.get(6, SECONDS);
            return true;
        } catch (java.util.concurrent.TimeoutException e) {
            cancel.set(true);
            assertThatThrownBy(() -> sweep.get(5, SECONDS))
                    .hasCauseInstanceOf(CancellationException.class);
            return false;
        }
    }

    @Test
    void aRenameWaitingForASlowClassHoldsNoOtherBack() throws Exception {
        var symbols = new ReentrantLock();
        var cancel = new AtomicBoolean();
        var ran = new AtomicBoolean();
        var rename =
                CompletableFuture.runAsync(() ->
                        gate.exclusively(
                                symbols,
                                () -> {
                                    if (cancel.get()) throw new CancellationException();
                                },
                                () -> ran.getAndSet(true)));
        try {
            Thread.sleep(500); // it is waiting for the write side
            for (int i = 0; i < 5; i++) {
                CompletableFuture.supplyAsync(() -> gate.reading(() -> "read")).get(2, SECONDS);
                Thread.sleep(100);
            }
            assertThat(ran).isFalse();
        } finally {
            cancel.set(true);
        }
        assertThatThrownBy(() -> rename.get(5, SECONDS))
                .isInstanceOfAny(
                        CancellationException.class, java.util.concurrent.ExecutionException.class);
        assertThat(ran).isFalse();
    }

    @Test
    void aRenameRunsOnceTheSlowClassIsDone() throws Exception {
        var symbols = new ReentrantLock();
        var rename =
                CompletableFuture.supplyAsync(
                        () -> gate.exclusively(symbols, () -> {}, symbols::isHeldByCurrentThread));
        Thread.sleep(300);
        assertThat(rename).isNotDone();
        done.countDown();
        assertThat(rename.get(5, SECONDS)).isTrue();
        assertThat(symbols.isLocked()).isFalse();
    }

    @Test
    void theSweepIsLeftForLaterAndTriedAgain() throws Exception {
        decompiled(EVERY);
        assertThat(goesOn()).isTrue();
        assertThat(sweeps).hasValue(0);

        // Not at once: some classes later, when the slow one may be over.
        done.countDown();
        slow.join(5_000);
        decompiled(EVERY / 10 - 1);
        gate.sweepIfDue(() -> {});
        assertThat(sweeps).hasValue(0);
        decompiled(1);
        gate.sweepIfDue(() -> {});
        assertThat(sweeps).hasValue(1);
    }

    @Test
    void pastThreeTimesTheIntervalItWaitsForTheSweep() throws Exception {
        decompiled(3 * EVERY);
        assertThat(goesOn()).isFalse();
        assertThat(sweeps).hasValue(0);
    }
}
