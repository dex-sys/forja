package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class CodeTextsTest {

    @Test
    void oneThatCameDamagedFromDiskIsNotKept() {
        var texts = new CodeTexts();
        var good = new CodeTexts().put("a", "some code");
        for (var bad :
                List.of(
                        new CodeTexts.Stored(new byte[] {1, 2, 3}, 5),
                        new CodeTexts.Stored(good.data(), good.length() + 1),
                        new CodeTexts.Stored(good.data(), good.length() - 1))) {
            texts.put("a", bad);
            assertThat(texts.keysWhere(code -> true)).isEmpty();
            assertThat(texts.size()).isZero();
        }
        texts.put("a", good);
        assertThat(texts.get("a")).isEqualTo("some code");
        texts.put("empty", new CodeTexts().put("e", ""));
        assertThat(texts.get("empty")).isEmpty();
    }

    @Test
    void givesBackWhatItKept() {
        var texts = new CodeTexts();
        String code = "class A { String s = \"año €\"; }\n".repeat(2_000);
        texts.put("a", code);
        texts.put("empty", "");
        assertThat(texts.get("a")).isEqualTo(code);
        assertThat(texts.get("empty")).isEmpty();
        assertThat(texts.get("b")).isNull();
    }

    @Test
    void keepsNothingPastItsBudget() {
        var texts = new CodeTexts(60);
        texts.put("a", "a".repeat(100));
        texts.put("b", "b".repeat(100_000));
        assertThat(texts.size()).isEqualTo(1);
        assertThat(texts.get("a")).hasSize(100);
        assertThat(texts.get("b")).isNull();
        texts.clear();
        assertThat(texts.get("a")).isNull();
    }
}
