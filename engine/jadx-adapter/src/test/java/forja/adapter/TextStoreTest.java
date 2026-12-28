package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** The file of the code searched, whole and damaged. */
class TextStoreTest {

    private static final String SHA = "0".repeat(64);

    @TempDir Path dir;

    private Path file() {
        return dir.resolve(SHA).resolve(TextStore.FILE);
    }

    private TextStore open(String key) {
        return TextStore.open(dir, SHA, List.of(key));
    }

    private Map<String, String> read(String key) {
        var out = new LinkedHashMap<String, String>();
        try (TextStore store = open(key)) {
            store.readAll((name, data, length) -> out.put(name, length + Arrays.toString(data)));
        }
        return out;
    }

    private void write(String... names) {
        try (TextStore store = open("k")) {
            store.readAll((name, data, length) -> {});
            for (String name : names) store.append(name, name.getBytes(), name.length());
        }
    }

    @Test
    void whatIsAddedIsThereInOrderInEveryLaterSession() {
        write("a", "ñandú");
        write("c");
        assertThat(read("k").keySet()).containsExactly("a", "ñandú", "c");
        assertThat(read("k")).containsEntry("a", "1[97]");
    }

    @Test
    void anotherKeyStartsTheFileAgain() {
        write("a");
        assertThat(read("other")).isEmpty();
        assertThat(read("k")).isEmpty();
    }

    @Test
    void aFileCutAnywhereKeepsTheRecordsBeforeAndGoesOn() throws IOException {
        write("first", "second");
        byte[] whole = Files.readAllBytes(file());
        int one = TextStore.RECORD_HEAD + 2 * "first".length();
        for (int cut = 0; cut < whole.length; cut++) {
            Files.write(file(), Arrays.copyOf(whole, cut));
            List<String> kept = cut >= TextStore.HEADER + one ? List.of("first") : List.of();
            assertThat(read("k").keySet()).as("cut at %d", cut).containsExactlyElementsOf(kept);
            write("later");
            assertThat(read("k").keySet()).as("after %d", cut).endsWith("later").containsAll(kept);
        }
    }

    @Test
    void aFlippedByteEndsTheReadingThere() throws IOException {
        write("first", "second");
        byte[] whole = Files.readAllBytes(file());
        for (int i = 0; i < whole.length; i++) {
            byte[] damaged = whole.clone();
            damaged[i] ^= 0x41;
            Files.write(file(), damaged);
            boolean inSecond = i >= whole.length - TextStore.RECORD_HEAD - 2 * "second".length();
            assertThat(read("k").keySet())
                    .as("byte %d", i)
                    .containsExactlyElementsOf(inSecond ? List.of("first") : List.of());
        }
    }

    @Test
    void lengthsThatLieReserveNothing() throws IOException {
        write("a");
        byte[] whole = Files.readAllBytes(file());
        for (int[] lie :
                new int[][] {{2, Integer.MAX_VALUE}, {2, -1}, {6, Integer.MAX_VALUE}, {6, -5}}) {
            byte[] damaged = whole.clone();
            ByteBuffer.wrap(damaged).putInt(TextStore.HEADER + lie[0], lie[1]);
            Files.write(file(), damaged);
            assertThat(read("k")).isEmpty();
        }
    }

    @Test
    void oneThatOnlyReadsDoesNotTakeWhatWasWrittenWithAnotherKey() throws IOException {
        write("a");
        var found = new ArrayList<String>();
        try (TextStore first = open("k");
                TextStore second = open("k")) {
            Path elsewhere = dir.resolve("e");
            try (TextStore other = TextStore.open(elsewhere, SHA, List.of("other"))) {
                other.readAll((name, data, length) -> {});
                other.append("b", new byte[] {1}, 1);
            }
            Files.write(file(), Files.readAllBytes(elsewhere.resolve(SHA).resolve(TextStore.FILE)));
            second.readAll((name, data, length) -> found.add(name));
            first.append("c", new byte[] {1}, 1);
        }
        assertThat(found).isEmpty();
    }

    @Test
    void aFolderThatCannotBeWrittenIsNoStore() throws IOException {
        Path taken = Files.writeString(dir.resolve("taken"), "");
        assertThat(TextStore.open(taken, SHA, List.of("k"))).isNull();
    }

    @Test
    void anInterruptedThreadDoesNotEndTheStore() {
        try (TextStore store = open("k")) {
            store.readAll((name, data, length) -> {});
            Thread.currentThread().interrupt();
            store.append("a", new byte[] {1}, 1);
            assertThat(Thread.interrupted()).isTrue();
            store.append("b", new byte[] {1}, 1);
        }
        try (TextStore store = open("k")) {
            Thread.currentThread().interrupt();
            store.readAll((name, data, length) -> {});
            assertThat(Thread.interrupted()).isTrue();
            store.append("c", new byte[] {1}, 1);
        }
        assertThat(read("k").keySet()).containsExactly("a", "b", "c");
    }
}
