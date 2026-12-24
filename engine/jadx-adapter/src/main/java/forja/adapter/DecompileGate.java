package forja.adapter;

import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.BooleanSupplier;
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

    /** How long a sweep that is due is tried before the search goes on without it. */
    private static final long GIVE_UP_NANOS = TimeUnit.SECONDS.toNanos(2);

    /** Past this many times the interval, a sweep is waited for as long as it takes. */
    private static final int MUST_SWEEP = 3;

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

    /** The count at which the next sweep is tried: later than usual after giving one up. */
    private volatile int due;

    DecompileGate(int every, Runnable sweep) {
        this.every = every;
        this.due = every;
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

    /**
     * Runs {@code work}, which changes jadx's names, with nothing decompiling (S3-01), and holding
     * {@code also}. It waits as long as it takes, but a class that takes minutes holds back only
     * this: the others are read meanwhile.
     *
     * @param checkCancelled called while waiting; throws to stop, and then nothing is run
     */
    <T> T exclusively(Lock also, Runnable checkCancelled, Supplier<T> work) {
        try {
            lockToWrite(also, checkCancelled, () -> false);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new CancellationException("Interrupted while waiting to rename");
        }
        try {
            return work.get();
        } finally {
            also.unlock();
            lock.writeLock().unlock();
        }
    }

    /**
     * Takes the write side, and {@code also} if there is one, in short tries: the lock is fair, so
     * whoever waits for it holds back every new read. Neither is held while the other is waited
     * for.
     *
     * @return false if {@code giveUp} said so between two tries
     */
    private boolean lockToWrite(Lock also, Runnable checkCancelled, BooleanSupplier giveUp)
            throws InterruptedException {
        while (true) {
            if (lock.writeLock().tryLock(WRITE_WAIT_MS, TimeUnit.MILLISECONDS)) {
                if (also == null || also.tryLock()) return true;
                lock.writeLock().unlock();
            }
            checkCancelled.run();
            if (giveUp.getAsBoolean()) return false;
            Thread.sleep(RETRY_PAUSE_MS);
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
     * wait, so none goes on filling the memory. A class that takes minutes must not freeze the
     * search: after a while the sweep is left for some classes later, unless too many wait for it.
     * Not to be called inside {@link #reading}.
     *
     * @param checkCancelled called while waiting; throws to stop
     */
    void sweepIfDue(Runnable checkCancelled) {
        while (sinceSweep.get() >= due) {
            checkCancelled.run();
            try {
                if (!sweeping.tryLock(WAIT_SLICE_MS, TimeUnit.MILLISECONDS)) continue;
                try {
                    if (sinceSweep.get() >= due) sweep(checkCancelled);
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
        long start = System.nanoTime();
        boolean locked =
                lockToWrite(
                        null,
                        checkCancelled,
                        () -> {
                            int waiting = sinceSweep.get();
                            long limit = (long) MUST_SWEEP * every;
                            if (waiting >= limit || System.nanoTime() - start <= GIVE_UP_NANOS) {
                                return false;
                            }
                            due = (int) Math.min(waiting + Math.max(1L, every / 10), limit);
                            return true;
                        });
        if (!locked) return;
        try {
            due = every;
            sinceSweep.set(0);
            sweep.run();
        } finally {
            lock.writeLock().unlock();
        }
    }
}
