package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class CodeTextsTest {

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
