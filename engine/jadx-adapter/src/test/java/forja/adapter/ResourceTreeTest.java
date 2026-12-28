package forja.adapter;

import static java.nio.charset.StandardCharsets.UTF_8;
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
        String deep = ResourceTree.clean("a/".repeat(5_000) + "conf.json");
        assertThat(deep.split("/")).hasSize(ResourceTree.MAX_DEPTH);
        assertThat(deep).startsWith("a/a/").endsWith("/conf.json");
        String wide = ResourceTree.clean("assets/" + "x".repeat(5_000) + "/conf.json");
        assertThat(wide).startsWith("assets/…").endsWith("/conf.json");
        String named = ResourceTree.clean("res/" + "😀".repeat(5_000) + "a.xml");
        assertThat(named).hasSizeLessThan(ResourceTree.MAX_PATH).endsWith("😀a.xml");
        // Whole characters only: the app sends the path back.
        assertThat(new String(named.getBytes(UTF_8), UTF_8)).isEqualTo(named);
    }

    @Test
    void noShortenedPathTakesThePlaceOfAnother() {
        String deep = "a/".repeat(40);
        assertThat(ResourceTree.clean(deep + "x/y.txt"))
                .isNotEqualTo(ResourceTree.clean(deep + "x_y.txt"))
                .isNotEqualTo(ResourceTree.clean(deep + "z/y.txt"));
        assertThat(ResourceTree.valuesPath("res/values/a/bs.xml"))
                .isNotEqualTo(ResourceTree.valuesPath("res/values/a_bs.xml"))
                .isNotEqualTo(ResourceTree.valuesPath("res/values/a\\bs.xml"));
    }

    @Test
    void theTypeOfAValuesFileMakesNoFolders() {
        assertThat(ResourceTree.valuesPath("res/values-es/strings.xml"))
                .isEqualTo("res/values-es/strings.xml");
        assertThat(ResourceTree.valuesPath("res/values/a/b/../cs.xml"))
                .matches("res/values/…[0-9a-f]{16}_a_b_\\.\\._cs\\.xml");
    }
}
