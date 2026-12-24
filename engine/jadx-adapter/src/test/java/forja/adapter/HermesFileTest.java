package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Objects;
import java.util.Random;
import java.util.concurrent.CancellationException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class HermesFileTest {

    private static HermesFile parse(byte[] bytes) {
        return HermesFile.parse(bytes, () -> {});
    }

    private static byte[] sample(String name) throws IOException {
        try (InputStream in =
                HermesFileTest.class.getResourceAsStream("/hermes/" + name + ".hbc")) {
            return Objects.requireNonNull(in, name).readAllBytes();
        }
    }

    @ParameterizedTest
    @CsvSource({
        "hermes-engine_0.11.0, 84",
        "react-native_0.72.17, 94",
        "react-native_0.76.9, 96",
        "hermes-compiler_250829098.0.19, 98"
    })
    void readsWhatTheOfficialCompilersWrite(String name, int version) throws IOException {
        HermesFile file = parse(sample(name));

        assertThat(file.version()).isEqualTo(version);
        assertThat(file.functions())
                .extracting(HermesFile.Function::name, HermesFile.Function::params)
                .contains(
                        tuple("global", 0),
                        tuple("openVault", 1),
                        tuple("decrypt", 2),
                        tuple("Session", 1),
                        tuple("refreshToken", 0),
                        tuple("start", 0));
        assertThat(file.strings())
                .extracting(HermesFile.Str::text)
                .contains("https://api.example.test/v1/login", "ñandú", "日本");
        assertThat(file.strings())
                .contains(new HermesFile.Str("refreshToken", true))
                .contains(new HermesFile.Str("https://api.example.test/v1/login", false));
        assertThat(file.functions())
                .allSatisfy(f -> assertThat(f.size()).isPositive())
                .allSatisfy(f -> assertThat(f.offset()).isBetween(128L, 2_000L));
        assertThat(file.stringCount()).isEqualTo(file.strings().size());
        assertThat(file.cut()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(ints = {96, 98})
    void readsBothLayouts(int version) {
        var builder =
                new HermesBuilder(version)
                        .string("plain é")
                        .identifier("secret")
                        .utf16("日本 \uD83D\uDE00")
                        .string("x".repeat(300))
                        .overflow("short");
        builder.largeFunction(1, 3, 7_000, 1_234);
        if (version < 98) builder.function(1, 1, 17, 900);

        HermesFile file = parse(builder.build());

        assertThat(file.strings())
                .extracting(HermesFile.Str::text, HermesFile.Str::identifier)
                .containsExactly(
                        tuple("plain é", false),
                        tuple("secret", true),
                        tuple("日本 \uD83D\uDE00", false),
                        tuple("x".repeat(300), false),
                        tuple("short", false));
        assertThat(file.functions().get(0))
                .isEqualTo(new HermesFile.Function("secret", 2, 7_000, 1_234));
        if (version < 98) {
            assertThat(file.functions().get(1))
                    .isEqualTo(new HermesFile.Function("secret", 0, 17, 900));
        }
    }

    @Test
    void cutsWhatIsOverTheLimits() {
        var builder = new HermesBuilder(96).string("y".repeat(HermesFile.MAX_STRING + 5));
        builder.largeFunction(0, 1, 1, 1);

        HermesFile file = parse(builder.build());

        assertThat(file.strings().get(0).text()).hasSize(HermesFile.MAX_STRING);
        assertThat(file.functions().get(0).name()).hasSize(HermesFile.MAX_NAME);
        assertThat(file.cut()).isTrue();
    }

    /** Every entry of the table may point at the same bytes: what is decoded has a total. */
    @Test
    void entriesThatShareTheirBytesDoNotFillTheMemory() {
        int entries = 5_000;
        var builder = new HermesBuilder(96).overflow("z".repeat(HermesFile.MAX_STRING));
        for (int i = 1; i < entries; i++) builder.string("");
        byte[] bytes = builder.build();
        var in = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        int table = 128 + 4; // one run of kinds
        for (int i = 1; i < entries; i++) in.putInt(table + i * 4, in.getInt(table));

        HermesFile file = parse(bytes);

        assertThat(file.strings().stream().mapToLong(s -> s.text().length()).sum())
                .isEqualTo(HermesFile.MAX_CHARS);
        assertThat(file.cut()).isTrue();
    }

    private static byte[] small() {
        return new HermesBuilder(96)
                .identifier("main")
                .utf16("日本")
                .overflow("over")
                .function(0, 1, 4, 200)
                .largeFunction(0, 2, 4, 200)
                .build();
    }

    @Test
    void namesAreReadWhenTheStringsTogetherAreOverTheirLimit() {
        var builder = new HermesBuilder(96);
        for (int i = 0; i <= HermesFile.MAX_CHARS / HermesFile.MAX_STRING; i++) {
            builder.string("x".repeat(HermesFile.MAX_STRING));
        }
        int name = HermesFile.MAX_CHARS / HermesFile.MAX_STRING + 1;
        builder.overflow("openVault").function(name, 1, 4, 128);

        HermesFile file = HermesFile.parse(builder.build(), () -> {});

        assertThat(file.strings().get(name).text()).isEmpty();
        assertThat(file.functions().get(0).name()).isEqualTo("openVault");
    }

    @Test
    void aFileCutShortAnywhereIsRefused() {
        byte[] whole = small();
        for (int length = 0; length < whole.length; length++) {
            byte[] cut = java.util.Arrays.copyOf(whole, length);
            assertThatThrownBy(() -> parse(cut))
                    .as("cut at %d", length)
                    .isInstanceOf(HermesFormatException.class);
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {40, 44, 48, 52, 56, 60}) // every count of the header
    void aHugeCountIsRefused(int at) {
        byte[] bytes = small();
        ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).putInt(at, 0xFFFFFFFF);
        assertThatThrownBy(() -> parse(bytes)).isInstanceOf(HermesFormatException.class);
    }

    @Test
    void offsetsOutsideAreRefused() {
        int functions = 128;
        int table = functions + 2 * 16 + 2 * 4; // two headers, two runs of kinds
        int overflow = table + 3 * 4;
        refused(table, (10_000 << 1) | (4 << 24), "past the end of the strings");
        refused(table, (7 << 1) | (255 << 24), "outside the overflow table");
        refused(overflow, 0x7fffffff, "past the end of the strings");
        refused(overflow + 4, 0xffffffff, "past the end of the strings");
        refused(functions + 4, 100 << 15, "not among the strings");
        refused(functions + 16, 0x1ffffff, "outside the file");
        // A UTF-16 string that fits in characters and not in bytes.
        refused(table + 4, 1 | (4 << 1) | (7 << 24), "past the end of the strings");
    }

    private static void refused(int at, int value, String reason) {
        byte[] bytes = small();
        ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).putInt(at, value);
        assertThatThrownBy(() -> parse(bytes))
                .as("%d at %d", value, at)
                .isInstanceOf(HermesFormatException.class)
                .hasMessageContaining(reason);
    }

    @Test
    void kindsThatDoNotAddUpAreAnUnknownLayout() {
        byte[] bytes = small();
        ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).putInt(128 + 32, 9);
        assertThatThrownBy(() -> parse(bytes)).hasMessage("unknown layout (bytecode version 96)");
    }

    /** Whatever the bytes say, it ends: with a file or with its own exception. */
    @Test
    void noRandomDamageEndsInAnotherError() throws IOException {
        byte[] whole = sample("react-native_0.76.9");
        var random = new Random(14);
        for (int i = 0; i < 5_000; i++) {
            byte[] bytes = whole.clone();
            for (int j = 0; j < 1 + i % 8; j++) {
                bytes[8 + random.nextInt(bytes.length - 8)] = (byte) random.nextInt();
            }
            try {
                parse(bytes);
            } catch (HermesFormatException expected) {
                assertThat(expected.getMessage()).isNotBlank();
            }
        }
    }

    @Test
    void stopsWhenCancelled() throws IOException {
        byte[] bytes = sample("react-native_0.76.9");
        assertThatThrownBy(() ->
                        HermesFile.parse(
                                bytes,
                                () -> {
                                    throw new CancellationException();
                                }))
                .isInstanceOf(CancellationException.class);
    }
}
