package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.ResourceContentResult;
import forja.protocol.ResourceType;
import java.util.List;
import org.junit.jupiter.api.Test;

/** What {@link ResourceTree} sends of a text, by its length (RNF-18). */
class ResourceTreeTest {

    @Test
    void textOverTheLimitIsDescribedNotSent() {
        // The table's values and binary XML are decoded: only the text's length tells.
        var over =
                ResourceTree.text(
                        "res:a.xml", ResourceType.XML, 10, "xml", "<a>long</a>", List.of(), 5);
        assertThat(over.show()).isEqualTo(ResourceContentResult.SHOW_FILE);
        assertThat(over.tooLarge()).isTrue();
        assertThat(over.code()).isNull();
        assertThat(over.size()).isEqualTo(11);

        var within =
                ResourceTree.text("res:a.xml", ResourceType.XML, 10, "xml", "<a/>", List.of(), 5);
        assertThat(within.show()).isEqualTo(ResourceContentResult.SHOW_TEXT);
        assertThat(within.code()).isEqualTo("<a/>");
    }

    @Test
    void theLimitIsTheOneOfTheDesign() {
        assertThat(ResourceTree.TEXT_LIMIT).isEqualTo(8_000_000);
        assertThat(ResourceTree.IMAGE_LIMIT).isEqualTo(16_000_000);
    }
}
