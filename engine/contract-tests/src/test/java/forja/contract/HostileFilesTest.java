package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import com.android.tools.smali.smali.Smali;
import com.android.tools.smali.smali.SmaliOptions;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.fixture.ArscBuilder;
import forja.protocol.LeftOutCode;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.Adler32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/**
 * Files that say that they have much more than they do, or that point to the same thing many times
 * (#240): the rest of the APK opens, and what is left out of its code is said.
 */
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class HostileFilesTest {
    private static final int HUGE = 0x7fffffff;
    private static final int NONE = -1;

    private static final String SMALI =
            """
            .class public La/Main;
            .super Ljava/lang/Object;
            .field public static all:[Ljava/lang/Object;
            .method public static text()Ljava/lang/String;
                .registers 1
                const-string v0, "say hello"
                return-object v0
            .end method
            .method public static array()[I
                .registers 2
                const/4 v0, 0x2
                new-array v0, v0, [I
                fill-array-data v0, :data
                return-object v0
                :data
                .array-data 4
                    0x11
                    0x22
                .end array-data
            .end method
            """;

    private static byte[] dex;

    @TempDir Path tmp;

    @BeforeAll
    static void assemble(@TempDir Path dir) throws Exception {
        Path smali = Files.writeString(dir.resolve("Main.smali"), SMALI);
        var options = new SmaliOptions();
        options.outputDexFile = dir.resolve("a.dex").toString();
        options.jobs = 1;
        assertThat(Smali.assemble(options, List.of(smali.toString()))).isTrue();
        dex = Files.readAllBytes(dir.resolve("a.dex"));
    }

    @Test
    void aGoodOneLeavesNothingOut() throws Exception {
        try (var p = open(Map.of("classes.dex", dex))) {
            assertThat(p.leftOut()).isNull();
            assertThat(code(p)).contains("say hello", "17, 34");
        }
    }

    /** Who writes the smali would make room for it, and Android does not load it. */
    @Test
    void aStringThatSaysItIsHugeLeavesItsDexOut() throws Exception {
        for (String text : List.of("say hello", "text")) {
            byte[] utf8 = text.getBytes(StandardCharsets.UTF_8);
            leavesOut(withString(text, joined(new byte[] {-1, -1, -1, -1, 7}, utf8, new byte[1])));
        }
    }

    /** Each within the limit, and jadx joins them all. */
    @Test
    void theSmaliOfTheClassesInsideSharesOneLimit() throws Exception {
        var classes = new ArrayList<>(List.of(saying("La/Main;", 1)));
        for (int i = 0; i < 40; i++) classes.add(saying("La/Main$C" + i + ";", 10));
        byte[] made = withString(assembled(classes), "say hello", longText());
        try (var p = open(Map.of("classes.dex", made))) {
            assertThat(p.classSmali("La/Main;").code())
                    .hasSizeLessThan(17_000_000)
                    .contains("Forja: the rest is left out");
        }
    }

    @Test
    void aClassWhoseCodeIsTooLargeSaysSo() throws Exception {
        byte[] all = assembled(List.of(saying("La/Main;", 3_000)));
        try (var p = open(Map.of("classes.dex", withString(all, "say hello", longText())))) {
            // The second one is from the cache.
            for (int i = 0; i < 2; i++) {
                assertThat(code(p)).startsWith("// Forja cannot show this class").hasLineCount(1);
            }
            TextMatcher large = TextMatcher.compile("large", true, false, false);
            var found = p.searchText(large, false, 0, 10, () -> {});
            assertThat(found.groups()).isEmpty();
            assertThat(found.failed()).isEqualTo(1);
        }
    }

    /** What only looks like code is no reason to not open the rest. */
    @Test
    void manyFalseDexFilesDoNotStopTheOpening() throws Exception {
        byte[] zeros = Arrays.copyOf("dex\n".getBytes(StandardCharsets.UTF_8), 24_000_000);
        var files = new LinkedHashMap<String, byte[]>();
        for (int i = 0; i < 20; i++) files.put("assets/" + i, zeros);
        files.put("classes.dex", dex);
        try (var p = open(files)) {
            assertThat(p.leftOut().count()).isEqualTo(20);
            assertThat(p.leftOut().names()).hasSize(5);
            assertThat(code(p)).contains("say hello");
        }
    }

    /** Good ones too: what the app has besides its code does not take the room of its code. */
    @Test
    void codeThatFillsTheMemoryDoesNotStopTheOpening() throws Exception {
        byte[] text = "y".repeat(20_000_000).getBytes(StandardCharsets.UTF_8);
        byte[] big = withString("say hello", joined(uleb(text.length), text, new byte[1]));
        long fit = Runtime.getRuntime().maxMemory() / 3 / big.length;
        var files = new LinkedHashMap<String, byte[]>();
        for (int i = 0; i <= fit; i++) files.put("assets/" + i + ".dex", big);
        // Android stops at the first number that is missing.
        files.put("classes9.dex", big);
        files.put("classes.dex", dex);
        try (var p = open(files)) {
            assertThat(p.leftOut().count()).isEqualTo(2);
            assertThat(code(p)).contains("say hello");
        }
    }

    /** jadx takes it by its name; whoever tampered with it puts it right when the app runs. */
    @Test
    void aClassWithAnotherStartIsRead() throws Exception {
        String own = HostileFilesTest.class.getName().replace('.', '/') + ".class";
        byte[] clazz;
        try (var in = HostileFilesTest.class.getClassLoader().getResourceAsStream(own)) {
            clazz = in.readAllBytes();
        }
        clazz[0] = 0;
        try (var p = open(Map.of("classes.dex", dex, "a/X.class", clazz))) {
            assertThat(p.classCode("Lforja/contract/HostileFilesTest;").code())
                    .contains("say hello");
        }
        opensTheRest(Map.of("a/X.class", new byte[100], "a/Y.class", new byte[0]));
    }

    /** All of them with the same million of parameters, none with annotations. */
    @Test
    void annotationsThatManyClassesShareAreNotFollowedForEver() throws Exception {
        var classes = new ArrayList<String>();
        for (int i = 0; i < 3_000; i++) classes.add(saying("Lb/C" + i + ";", 1));
        byte[] good = padded(assembled(classes));
        byte[] made = joined(good, ints(0, 0, 0, 1_000_000), new byte[8_000_000]);
        var in = little(made);
        for (int i = 0; i < in.getInt(96); i++)
            in.putInt(in.getInt(100) + 32 * i + 20, good.length);
        leavesOut(signed(made));
    }

    /** Not hostile: Android's own APK has them (Android 13). */
    @Test
    void aTableWithStagedNamesIsReadWhole() throws Exception {
        byte[] plain =
                new ArscBuilder().string("", "greeting", "hello").build("com.forja.fixtures");
        byte[] table = joined(plain, ints(0x000c0206, 20, 1, 0x7f010001, 0x7f010002));
        var in = little(table);
        int pack = 12 + in.getInt(16);
        in.putInt(4, table.length).putInt(pack + 4, in.getInt(pack + 4) + 20);
        try (var p = open(Map.of("classes.dex", dex, "resources.arsc", table))) {
            assertThat(p.resourceContent("res:res/values/strings.xml").code()).contains("hello");
        }
    }

    @Test
    void aVeryLongStringIsCut() throws Exception {
        byte[] text = "y".repeat(20_000_000).getBytes(StandardCharsets.UTF_8);
        byte[] said = joined(uleb(text.length), text, new byte[1]);
        try (var p = open(Map.of("classes.dex", withString("say hello", said)))) {
            assertThat(code(p)).hasSizeBetween(1_000_000, 1_100_000).contains("17, 34");
            assertThat(p.classSmali("La/Main;").code())
                    .hasSizeLessThan(17_000_000)
                    .contains("Forja: the rest is left out");
        }
    }

    @Test
    void aTypeOfTooManyDimensionsLeavesItsDexOut() throws Exception {
        String type = "[".repeat(60_000) + "I";
        byte[] said =
                joined(uleb(type.length()), type.getBytes(StandardCharsets.UTF_8), new byte[1]);
        leavesOut(withString("[Ljava/lang/Object;", said));
    }

    @Test
    void aClassThatIsThereManyTimesLeavesItsDexOut() throws Exception {
        var in = little(dex);
        int classes = in.getInt(100);
        byte[] one = new byte[32];
        in.get(classes, one);
        byte[] all = new byte[32 * 20_000];
        for (int i = 0; i < 20_000; i++) System.arraycopy(one, 0, all, 32 * i, 32);
        byte[] made = joined(padded(dex), all);
        little(made).putInt(96, 20_000).putInt(100, padded(dex).length);
        leavesOut(signed(made));
    }

    @Test
    void aDexCutShortLeavesItOut() throws Exception {
        leavesOut(Arrays.copyOf(dex, dex.length / 2));
    }

    /** What a packer hides is what the analyst needs to know of. */
    @Test
    void anEncryptedDexIsSaid() throws Exception {
        byte[] encrypted = dex.clone();
        for (int i = 0; i < encrypted.length; i++) encrypted[i] ^= 0x5a;
        leavesOut(encrypted);
    }

    @Test
    void aContainerWithAPartOfNoSizeIsLeftOut() throws Exception {
        var container = ByteBuffer.allocate(320).order(ByteOrder.LITTLE_ENDIAN);
        container.put("dex\n041\0".getBytes(StandardCharsets.UTF_8));
        container.putInt(32, 120).putInt(36, 120).putInt(112, 320);
        leavesOut(container.array());
    }

    /** Only that instruction is wrong: the rest of the class is there. */
    @Test
    void anArrayLongerThanItsMethodDoesNotHideTheRest() throws Exception {
        byte[] made = dex.clone();
        int at = indexOf(made, new byte[] {0, 3, 4, 0, 2, 0, 0, 0, 0x11});
        little(made).putInt(at + 4, 0x1fffffff);
        try (var p = open(Map.of("classes.dex", signed(made)))) {
            assertThat(p.leftOut()).isNull();
            assertThat(code(p)).contains("say hello");
        }
    }

    /** Its two sizes are in two places of the ZIP, and only one of them lies. */
    @Test
    void anEntryLargerThanTheFileIsNotRead() throws Exception {
        Path apk = lying(Map.of("classes.dex", dex, "assets/z", new byte[5]), "assets/z");
        try (var p = open(apk)) {
            assertThat(p.leftOut()).isNull();
            assertThat(code(p)).contains("say hello");
        }
    }

    /** One of a ZIP inside is not said: its code was not going to be here. */
    @Test
    void aDexLargerThanTheFileIsSaidIfItIsOfTheApk() throws Exception {
        Path inside = lying(Map.of("x.dex", new byte[5]), "x.dex");
        opensTheRest(Map.of("assets/p.zip", Files.readAllBytes(inside)));
        Path apk = lying(Map.of("classes.dex", dex, "classes2.dex", new byte[5]), "classes2.dex");
        try (var p = open(apk)) {
            assertThat(p.leftOut()).isEqualTo(new LeftOutCode(1, List.of("classes2.dex")));
            assertThat(code(p)).contains("say hello");
        }
    }

    /** 16 copies in each of 6 levels: 16 million files in 20 KB. */
    @Test
    void zipsInsideOthersAreNotFollowed() throws Exception {
        byte[] inner = {1};
        for (int level = 0; level < 6; level++) {
            var out = new ByteArrayOutputStream();
            try (var zip = new ZipOutputStream(out)) {
                for (int i = 0; i < 16; i++) {
                    zip.putNextEntry(new ZipEntry(i + ".zip"));
                    zip.write(inner);
                }
            }
            inner = out.toByteArray();
        }
        opensTheRest(Map.of("assets/n.zip", inner));
    }

    @Test
    void anXmlThatSaysItIsHugeIsDamaged() throws Exception {
        byte[] xml = joined(ints(0x00080003, HUGE), pool(HUGE, "a"));
        try (var p =
                open(
                        Map.of(
                                "classes.dex",
                                dex,
                                "AndroidManifest.xml",
                                xml,
                                "res/raw/x.xml",
                                xml))) {
            for (String id : List.of("res:AndroidManifest.xml", "res:res/raw/x.xml")) {
                assertThat(p.resourceContent(id).code()).contains("damaged");
            }
            assertThat(p.summary(() -> {}).status()).isEqualTo("unreadable");
            searches(p);
        }
    }

    /** Each attribute with a namespace that is looked for among all: hours, with no limit. */
    @Test
    void anXmlThatTakesTooLongIsTooLarge() throws Exception {
        int count = 60_000;
        var attributes = ByteBuffer.allocate(20 * count).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < count; i++) {
            attributes.putInt(2).putInt(1).putInt(NONE).putInt(0x10000008).putInt(1);
        }
        byte[] body = pool(0, "e", "n", "u:x", "p", "q");
        byte[] element =
                joined(
                        ints(0x00100102, 36 + 20 * count, 1, NONE, NONE, 0, 0x00140014, count, 0),
                        attributes.array());
        byte[] xml =
                joined(
                        ints(0x00080003, 8 + body.length + 3 * element.length),
                        body,
                        element,
                        element,
                        element);
        try (var p = open(Map.of("classes.dex", dex, "AndroidManifest.xml", xml))) {
            assertThat(p.resourceContent("res:AndroidManifest.xml").tooLarge()).isTrue();
        }
    }

    /** Not hostile: the text of an XML may not say the size of its value, and jadx goes back 2. */
    @Test
    void anXmlWithTextIsReadWhole() throws Exception {
        byte[] strings = pool(0, "pin", "secret");
        byte[] open = ints(0x00100102, 36, 1, NONE, NONE, 0, 0x00140014, 0, 0);
        byte[] text = ints(0x00100104, 28, 1, NONE, 1, 0, 0);
        byte[] close = ints(0x00100103, 24, 1, NONE, NONE, 0);
        byte[] body = joined(strings, open, text, close);
        byte[] xml = joined(ints(0x00080003, 8 + body.length), body);
        try (var p = open(Map.of("classes.dex", dex, "res/xml/a.xml", xml))) {
            assertThat(p.resourceContent("res:res/xml/a.xml").code()).contains("<pin>secret");
        }
    }

    @Test
    void aTableThatSaysItIsHugeIsNotRead() throws Exception {
        byte[] table = joined(ints(0x000c0002, HUGE, 1), pool(HUGE, "a"));
        opensTheRest(Map.of("resources.arsc", table));
        opensTheRest(Map.of("assets/x.arsc", table));
    }

    @Test
    void aPackageThatGoesOnAfterTheEndIsNotFollowed() throws Exception {
        byte[] names = pool(0, "a");
        byte[] name = Arrays.copyOf(new byte[] {'a'}, 256);
        byte[] table =
                joined(
                        ints(0x000c0002, HUGE, 1),
                        names,
                        ints(0x01200200, NONE, 0x7f),
                        name,
                        ints(288, 0, 288 + names.length, 0, 0),
                        names,
                        names);
        opensTheRest(Map.of("resources.arsc", table));
        opensTheRest(Map.of("assets/x.arsc", table));
    }

    /** With it as the second DEX: the first is there, and the notice says which is not. */
    private void leavesOut(byte[] bad) throws Exception {
        try (var p = open(Map.of("classes.dex", dex, "classes2.dex", bad))) {
            assertThat(p.leftOut()).isEqualTo(new LeftOutCode(1, List.of("classes2.dex")));
            assertThat(code(p)).contains("say hello");
        }
    }

    private void opensTheRest(Map<String, byte[]> hostile) throws Exception {
        var files = new LinkedHashMap<>(hostile);
        files.put("classes.dex", dex);
        try (var p = open(files)) {
            assertThat(p.leftOut()).isNull();
            assertThat(code(p)).contains("say hello");
            searches(p);
        }
    }

    private static void searches(JadxProject p) {
        TextMatcher hello = TextMatcher.compile("hello", true, false, false);
        assertThat(p.searchText(hello, false, 0, 10, () -> {}).groups()).hasSize(1);
        p.searchText(hello, true, 0, 10, () -> {});
    }

    private static String code(JadxProject p) {
        return p.classCode("La/Main;").code();
    }

    private JadxProject open(Map<String, byte[]> files) throws Exception {
        return open(apk(files));
    }

    private static JadxProject open(Path apk) throws Exception {
        return JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE);
    }

    /** An APK where {@code name} says that it is of 2 GB. */
    private Path lying(Map<String, byte[]> files, String name) throws Exception {
        Path apk = apk(files);
        byte[] zip = Files.readAllBytes(apk);
        int central = lastIndexOf(zip, name.getBytes(StandardCharsets.UTF_8)) - 46;
        var in = little(zip);
        int local = in.getInt(central + 42);
        in.putShort(central + 10, (short) 0).putInt(central + 20, HUGE).putInt(central + 24, HUGE);
        in.putShort(local + 8, (short) 0).putInt(local + 18, 0).putInt(local + 22, 0);
        return Files.write(apk, zip);
    }

    /** One DEX of several classes. */
    private byte[] assembled(List<String> classes) throws Exception {
        Path dir = Files.createTempDirectory(tmp, "smali");
        var files = new ArrayList<String>();
        for (String smali : classes) {
            files.add(Files.writeString(dir.resolve(files.size() + ".smali"), smali).toString());
        }
        var options = new SmaliOptions();
        options.outputDexFile = dir.resolve("a.dex").toString();
        assertThat(Smali.assemble(options, files)).isTrue();
        return Files.readAllBytes(dir.resolve("a.dex"));
    }

    private static String saying(String name, int times) {
        return ".class public "
                + name
                + "\n.super Ljava/lang/Object;\n.method public static f()V\n.registers 1\n"
                + ("const-string v0, \"say hello\"\n"
                                + "invoke-static {v0}, La/B;->g(Ljava/lang/String;)V\n")
                        .repeat(times)
                + "return-void\n.end method\n";
    }

    private static byte[] longText() {
        byte[] text = "y".repeat(1_000_000).getBytes(StandardCharsets.UTF_8);
        return joined(uleb(text.length), text, new byte[1]);
    }

    private Path apk(Map<String, byte[]> files) throws Exception {
        Path apk = Files.createTempFile(tmp, "a", ".apk");
        try (var zip = new ZipOutputStream(Files.newOutputStream(apk))) {
            for (var f : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(f.getKey()));
                zip.write(f.getValue());
            }
        }
        return apk;
    }

    /** The DEX with another string in the place of {@code text}, as {@code said} writes it. */
    private static byte[] withString(String text, byte[] said) {
        return withString(dex, text, said);
    }

    private static byte[] withString(byte[] dex, String text, byte[] said) {
        var in = little(dex);
        byte[] made = joined(dex, said);
        for (int i = 0; i < in.getInt(56); i++) {
            int id = in.getInt(60) + 4 * i;
            int at = in.getInt(id);
            byte[] now = new byte[dex[at]];
            in.get(at + 1, now);
            if (!new String(now, StandardCharsets.UTF_8).equals(text)) continue;
            little(made).putInt(id, dex.length);
            return signed(made);
        }
        throw new IllegalStateException("There is no " + text);
    }

    /** Its size and checksum, as they are now. */
    private static byte[] signed(byte[] made) {
        little(made).putInt(32, made.length);
        var sum = new Adler32();
        sum.update(made, 12, made.length - 12);
        little(made).putInt(8, (int) sum.getValue());
        return made;
    }

    /** A pool of strings that says that it takes {@code size}, or what it does if 0. */
    private static byte[] pool(int size, String... strings) {
        var data = new ByteArrayOutputStream();
        int[] offsets = new int[strings.length];
        for (int i = 0; i < strings.length; i++) {
            offsets[i] = data.size();
            data.write(strings[i].length());
            data.write(0);
            data.writeBytes(strings[i].getBytes(StandardCharsets.UTF_16LE));
            data.write(0);
            data.write(0);
        }
        byte[] text = padded(data.toByteArray());
        int start = 28 + 4 * strings.length;
        int whole = size == 0 ? start + text.length : size;
        return joined(ints(0x001c0001, whole, strings.length, 0, 0, start, 0), ints(offsets), text);
    }

    private static ByteBuffer little(byte[] bytes) {
        return ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
    }

    private static byte[] ints(int... values) {
        byte[] out = new byte[4 * values.length];
        for (int i = 0; i < values.length; i++) little(out).putInt(4 * i, values[i]);
        return out;
    }

    private static byte[] uleb(int value) {
        var out = new ByteArrayOutputStream();
        for (int left = value; ; left >>>= 7) {
            if (left < 0x80) {
                out.write(left);
                return out.toByteArray();
            }
            out.write(left & 0x7f | 0x80);
        }
    }

    private static byte[] padded(byte[] bytes) {
        return Arrays.copyOf(bytes, (bytes.length + 3) / 4 * 4);
    }

    private static byte[] joined(byte[]... parts) {
        var out = new ByteArrayOutputStream();
        for (byte[] part : parts) out.writeBytes(part);
        return out.toByteArray();
    }

    private static int indexOf(byte[] in, byte[] what) {
        for (int i = 0; ; i++) {
            if (Arrays.equals(in, i, i + what.length, what, 0, what.length)) return i;
        }
    }

    private static int lastIndexOf(byte[] in, byte[] what) {
        for (int i = in.length - what.length; ; i--) {
            if (Arrays.equals(in, i, i + what.length, what, 0, what.length)) return i;
        }
    }
}
