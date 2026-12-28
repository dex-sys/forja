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

    @Test
    void aPathHasSoManyFoldersAndCharactersAtMost() {
        assertThat(ResourceTree.clean("a/./b//../c.txt")).isEqualTo("a/b/c.txt");
        String deep = ResourceTree.clean("a/".repeat(5_000) + "b.txt");
        assertThat(deep.split("/")).hasSize(ResourceTree.MAX_DEPTH);
        assertThat(deep).hasSize(ResourceTree.MAX_PATH);
        // One that is only long keeps its start, and is told from another that starts the same.
        String one = ResourceTree.clean("res/" + "x".repeat(5_000) + "1");
        assertThat(one).hasSize(ResourceTree.MAX_PATH).startsWith("res/xxx");
        assertThat(one).isNotEqualTo(ResourceTree.clean("res/" + "x".repeat(5_000) + "2"));
    }

    @Test
    void theTypeOfAValuesFileMakesNoFolders() {
        assertThat(ResourceTree.valuesPath("res/values-es/strings.xml"))
                .isEqualTo("res/values-es/strings.xml");
        assertThat(ResourceTree.valuesPath("res/values/a/b/../cs.xml"))
                .isEqualTo("res/values/a_b_.._cs.xml");
    }
}
