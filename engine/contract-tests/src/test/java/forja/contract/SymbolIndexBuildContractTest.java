package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import forja.adapter.JadxProject;
import java.time.Duration;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

/**
 * Building the symbol index (S2-05) can be cancelled, and so can waiting for it: a search must not
 * hold a worker until someone else's build ends, nor a build hold the project after a close.
 */
class SymbolIndexBuildContractTest {

    /** Throws as soon as it is called: a request the app has already cancelled. */
    private static final Runnable CANCELLED =
            () -> {
                throw new CancellationException("cancelled by the app");
            };

    @Test
    void aSearchWaitingForTheIndexStopsWhenCancelled() throws Exception {
        try (JadxProject project = Fixtures.open()) {
            var building = new CountDownLatch(1);
            var release = new CountDownLatch(1);
            var calls = new AtomicInteger();
            // The builder's own check: the first call is before the build, the second inside it.
            Runnable slowBuild =
                    () -> {
                        if (calls.incrementAndGet() != 2) return;
                        building.countDown();
                        try {
                            release.await(30, TimeUnit.SECONDS);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                        }
                    };
            var builder = CompletableFuture.supplyAsync(() -> project.symbolCount(slowBuild));
            assertThat(building.await(10, TimeUnit.SECONDS)).isTrue();

            // A search that starts waiting, then the app cancels it: it gives up without the index.
            var cancelled = new AtomicBoolean();
            var waiting = new CountDownLatch(1);
            Runnable app =
                    () -> {
                        waiting.countDown();
                        if (cancelled.get())
                            throw new CancellationException("cancelled by the app");
                    };
            var search =
                    CompletableFuture.supplyAsync(() -> project.searchSymbols("Calc", 10, app));
            assertThat(waiting.await(10, TimeUnit.SECONDS)).isTrue();
            Thread.sleep(200); // well into the wait
            assertThat(search).isNotDone();
            cancelled.set(true);
            assertTimeoutPreemptively(
                    Duration.ofSeconds(5),
                    () ->
                            assertThatThrownBy(search::join)
                                    .hasCauseInstanceOf(CancellationException.class));

            release.countDown();
            assertThat(builder.get(10, TimeUnit.SECONDS)).isPositive();
            assertThat(project.searchSymbols("Calc", 10, () -> {}).hits()).isNotEmpty();
        }
    }

    @Test
    void aCancelledBuildLeavesNothingBehindAndTheNextSearchBuildsIt() throws Exception {
        try (JadxProject project = Fixtures.open()) {
            assertThatThrownBy(() -> project.symbolCount(CANCELLED))
                    .isInstanceOf(CancellationException.class);
            var calls = new AtomicInteger();
            // Cancelled inside the build (its second check), not before it.
            Runnable midBuild =
                    () -> {
                        if (calls.incrementAndGet() == 2)
                            throw new CancellationException("closing");
                    };
            assertThatThrownBy(() -> project.symbolCount(midBuild))
                    .isInstanceOf(CancellationException.class);
            assertThat(project.searchSymbols("Calc", 10, () -> {}).hits()).isNotEmpty();
        }
    }
}
