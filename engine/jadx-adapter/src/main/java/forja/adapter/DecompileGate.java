package forja.adapter;

import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Supplier;

/**
 * Lets a search free jadx's memory while others decompile (S2-07). jadx keeps every dependency of a
 * decompiled class processed, about half a megabyte each, so going through an APK would exhaust the
 * heap. Unloading them is only safe while nothing decompiles: decompiling one class takes the read
 * side, the sweep the write side.
 *
 * <p>Searches sweep; opening a class never does, and waits for a sweep a quarter of a second at
 * most.
 */
final class DecompileGate {

    static final int DEFAULT_SWEEP_EVERY = 1_000;

    /** The longest the sweep waits for the decompiles running, holding back new ones. */
    private static final long WRITE_WAIT_MS = 250;

    /** The pause between two tries, for the decompiles held back to go on. */
    private static final long RETRY_PAUSE_MS = 50;

    private static final long WAIT_SLICE_MS = 20;

    private final int every;
    private final Runnable sweep;
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock(true);
    private final ReentrantLock sweeping = new ReentrantLock();
    private final AtomicInteger sinceSweep = new AtomicInteger();
    private final AtomicLong total = new AtomicLong();

    DecompileGate(int every, Runnable sweep) {
        this.every = every;
        this.sweep = sweep;
    }

    /** Runs {@code work}, which reads one class of jadx, with no sweep meanwhile. */
    <T> T reading(Supplier<T> work) {
        lock.readLock().lock();
        try {
            return work.get();
        } finally {
            lock.readLock().unlock();
        }
    }

    /** Counts a class decompiled. */
    void decompiled() {
        sinceSweep.incrementAndGet();
        total.incrementAndGet();
    }

    long total() {
        return total.get();
    }

    /**
     * Sweeps if enough classes were decompiled since the last time. One caller does it and the rest
     * wait, so none goes on filling the memory. Not to be called inside {@link #reading}.
     *
     * @param checkCancelled called while waiting; throws to stop
     */
    void sweepIfDue(Runnable checkCancelled) {
        while (sinceSweep.get() >= every) {
            checkCancelled.run();
            try {
                if (!sweeping.tryLock(WAIT_SLICE_MS, TimeUnit.MILLISECONDS)) continue;
                try {
                    if (sinceSweep.get() >= every) sweep(checkCancelled);
                } finally {
                    sweeping.unlock();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new CancellationException("Interrupted while freeing memory");
            }
        }
    }

    private void sweep(Runnable checkCancelled) throws InterruptedException {
        while (!lock.writeLock().tryLock(WRITE_WAIT_MS, TimeUnit.MILLISECONDS)) {
            checkCancelled.run();
            Thread.sleep(RETRY_PAUSE_MS);
        }
        try {
            sinceSweep.set(0);
            sweep.run();
        } finally {
            lock.writeLock().unlock();
        }
    }
}
