package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import jadx.api.ICodeInfo;
import jadx.api.impl.SimpleCodeInfo;
import org.junit.jupiter.api.Test;

class LruCodeCacheTest {

    private static ICodeInfo code(int chars) {
        return new SimpleCodeInfo("x".repeat(chars));
    }

    @Test
    void aMissIsEmptyNotNull() {
        var cache = new LruCodeCache(100);
        assertThat(cache.get("A")).isSameAs(ICodeInfo.EMPTY);
        assertThat(cache.getCode("A")).isNull();
        assertThat(cache.contains("A")).isFalse();
    }

    @Test
    void evictsTheLeastRecentlyUsedOverBudget() {
        var cache = new LruCodeCache(100);
        cache.add("A", code(40));
        cache.add("B", code(40));
        cache.get("A"); // A is now more recent than B
        cache.add("C", code(40));

        assertThat(cache.contains("A")).isTrue();
        assertThat(cache.contains("B")).isFalse();
        assertThat(cache.contains("C")).isTrue();
    }

    @Test
    void keepsTheNewestClassEvenIfItAloneExceedsTheBudget() {
        var cache = new LruCodeCache(10);
        cache.add("A", code(5));
        cache.add("Big", code(50));
        assertThat(cache.size()).isEqualTo(1);
        assertThat(cache.getCode("Big")).hasSize(50);
    }

    @Test
    void replacingAndRemovingKeepTheWeightRight() {
        var cache = new LruCodeCache(100);
        cache.add("A", code(90));
        cache.add("A", code(10)); // replaces: 10 in use, not 100
        cache.add("B", code(80));
        assertThat(cache.size()).isEqualTo(2);
        cache.remove("A");
        cache.add("C", code(20));
        assertThat(cache.size()).isEqualTo(2);
        cache.close();
        assertThat(cache.size()).isZero();
    }

    @Test
    void aSearchReadsTheCacheAndLeavesItAsItWas() {
        var cache = new LruCodeCache(100);
        cache.add("A", code(40));
        cache.add("B", code(40));
        cache.withoutCaching(() -> {
            assertThat(cache.get("A").getCodeStr()).hasSize(40);
            assertThat(cache.get("C")).isSameAs(ICodeInfo.EMPTY);
            cache.add("C", code(90));
            return null;
        });
        assertThat(cache.contains("C")).isFalse();
        // A was read, not used: it is still the eldest.
        cache.add("D", code(40));
        assertThat(cache.contains("A")).isFalse();
        assertThat(cache.contains("B")).isTrue();
    }
}
