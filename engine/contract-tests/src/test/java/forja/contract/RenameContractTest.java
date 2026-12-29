package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.TextMatcher;
import forja.protocol.ClassCodeResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.NodeRenameResult;
import forja.protocol.RenameCheck;
import forja.protocol.RenameEntry;
import forja.protocol.RenameRefused;
import forja.protocol.SymbolHit;
import forja.protocol.TreeNode;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Renaming symbols (S3-01), on {@code resources/rename}: a new project for each test. */
class RenameContractTest {

    private static final String P = "Lcom/forja/rn/";
    private static final String BASE = P + "Base;";
    private static final String SUB = P + "Sub;";
    private static final String USER = P + "User;";
    private static final String INDIRECT = P + "Indirect;";
    private static final String OUTER = P + "Outer;";
    private static final String INNER = P + "Outer$Inner;";
    private static final String OTHER = P + "Outer$Other;";
    private static final String LOCALS = P + "Locals;";
    private static final String COLOR = P + "Color;";
    private static final String TASK = P + "Task;";

    private static final String FIELD = BASE + "->f:I";
    private static final String STATIC = BASE + "->total:I";
    private static final String RESERVED = BASE + "->do:I";
    private static final String A = BASE + "->a()V";
    private static final String A_SUB = SUB + "->a()V";
    private static final String A_INT = BASE + "->a(I)V";
    private static final String ODD = BASE + "->א()V";
    private static final String SECRET = OUTER + "->secret:I";
    private static final String SUM = LOCALS + "->sum(II)I";
    private static final String WIDE = LOCALS + "->wide(JI)J";

    private JadxProject project;

    @BeforeEach
    void open() throws IOException, URISyntaxException, InputException {
        Path dir = Path.of(RenameContractTest.class.getResource("/rename").toURI());
        try (Stream<Path> files = Files.walk(dir)) {
            project =
                    JadxProject.open(
                            files.filter(p -> p.toString().endsWith(".smali")).sorted().toList(),
                            JadxProject.Options.defaults(),
                            OpenListener.NONE);
        }
    }

    @AfterEach
    void close() {
        project.close();
    }

    private String code(String classId) {
        return project.classCode(classId).code();
    }

    private NodeRenameResult rename(String id, String name) {
        return project.rename(id, name);
    }

    private NodeRenameResult done(String id, String name) {
        NodeRenameResult result = rename(id, name);
        assertThat(result.refused()).as("%s -> %s", id, name).isNull();
        return result;
    }

    private void refused(String id, String name, String reason) {
        NodeRenameResult result = rename(id, name);
        assertThat(result.refused()).as("%s -> %s", id, name).isNotNull();
        assertThat(result.refused().reason()).isEqualTo(reason);
        assertThat(result.changed()).isEmpty();
    }

    private String name(String id) {
        return project.describe(List.of(id), () -> {}).getFirst().name();
    }

    private String signature(String id) {
        return project.describe(List.of(id), () -> {}).getFirst().signature();
    }

    private static boolean word(String code, String word) {
        return Pattern.compile(
                        "(?<![\\p{L}\\p{N}_$])" + Pattern.quote(word) + "(?![\\p{L}\\p{N}_$])")
                .matcher(code.replaceAll("(?s)/\\*.*?\\*/|//[^\n]*", ""))
                .find();
    }

    /** What the lists write next to a name (#185): of the symbols found, and of the tree. */
    private List<String> written(String id) {
        String name = name(id);
        SymbolHit hit =
                project.searchSymbols(name, 50, () -> {}).hits().stream()
                        .filter(h -> h.id().equals(id))
                        .findFirst()
                        .orElseThrow();
        TreeNode node =
                project.children(id.substring(0, id.indexOf("->"))).stream()
                        .filter(n -> n.id().equals(id))
                        .findFirst()
                        .orElseThrow();
        return Arrays.asList(hit.detail(), node.params(), node.type());
    }

    @Test
    void theListsWriteTheTypesOfASignatureWithTheNamesOfNow() {
        String go = USER + "->go(" + SUB + ")I";
        String some = P + "Holder;->some:Ljava/util/List;";
        assertThat(written(go)).containsExactly("(Sub)", "(Sub)", "int");
        assertThat(written(some))
                .containsExactly("List<? extends Item>", null, "List<? extends Item>");

        done(SUB, "Screen");
        done(P + "Item;", "Product");
        assertThat(written(go)).containsExactly("(Screen)", "(Screen)", "int");
        assertThat(written(some))
                .containsExactly("List<? extends Product>", null, "List<? extends Product>");
        // And with its own name changed too, or both back.
        done(go, "open");
        assertThat(written(go)).containsExactly("(Screen)", "(Screen)", "int");
        project.setRenames(List.of());
        assertThat(written(go)).containsExactly("(Sub)", "(Sub)", "int");
    }

    /** As the code writes them: a {@code T} without its bounds, and what a generic class holds. */
    @Test
    void theListsWriteGenericTypesAsTheCode(@TempDir Path dir) throws Exception {
        String item = "Lcom/x/Item;";
        String box = "Lcom/x/Box;";
        String deep = "[[[[[[[[[[" + item;
        String nested = "Ljava/util/List<".repeat(8) + item + ">;".repeat(8);
        Path files =
                Files.writeString(
                        dir.resolve("Box.smali"),
                        ".class public "
                                + box
                                + "\n.super Ljava/lang/Object;\n"
                                + signed("<T:" + item + ">Ljava/lang/Object;")
                                + ".field public one:"
                                + item
                                + "\n"
                                + signed("TT;")
                                + ".end field\n.field public held:Lcom/x/Box$In;\n"
                                + signed("Lcom/x/Box<" + item + ">.In;")
                                + ".end field\n.field public nested:Ljava/util/List;\n"
                                + signed(nested)
                                + ".end field\n.field public deep:"
                                + deep
                                + "\n");
        Path in = Files.writeString(dir.resolve("In.smali"), plain("Lcom/x/Box$In;"));
        Path of = Files.writeString(dir.resolve("Item.smali"), plain(item));
        close();
        project =
                JadxProject.open(
                        List.of(files, in, of), JadxProject.Options.defaults(), OpenListener.NONE);
        for (String now : List.of("Item", "Product")) {
            if (now.equals("Product")) done(item, now);
            var types =
                    Map.of(
                            "one:" + item,
                            "T",
                            "held:Lcom/x/Box$In;",
                            "Box<" + now + ">.In",
                            "nested:Ljava/util/List;",
                            "List<".repeat(8) + now + ">".repeat(8),
                            "deep:" + deep,
                            now + "[]".repeat(10));
            types.forEach((field, type) ->
                    assertThat(written(box + "->" + field))
                            .as(field)
                            .containsExactly(type, null, type));
        }
    }

    /** Of a split APK, or one dex of several: the class around it is not there. */
    @Test
    void aGenericTypeInsideAClassThatIsNotInTheApk(@TempDir Path dir) throws Exception {
        String holder = "Lcom/x/Holder;";
        Path in = Files.writeString(dir.resolve("In.smali"), plain("Lcom/x/Gone$In;"));
        Path of =
                Files.writeString(
                        dir.resolve("Holder.smali"),
                        plain(holder)
                                + ".field public held:Lcom/x/Gone$In;\n"
                                + signed("Lcom/x/Gone<Ljava/lang/String;>.In;")
                                + ".end field\n");
        close();
        project =
                JadxProject.open(
                        List.of(in, of), JadxProject.Options.defaults(), OpenListener.NONE);
        String type = "Gone<String>.In";
        assertThat(written(holder + "->held:Lcom/x/Gone$In;")).containsExactly(type, null, type);
    }

    /** An array's {@code clone()} is not of the APK, but the array is of a class that is. */
    @Test
    void aGraphNamesTheClassOfAnOutsideCallAsTheCode() {
        done(COLOR, "Tint");
        assertThat(project.classCalls(COLOR, () -> {}).nodes())
                .filteredOn(n -> n.name().equals("clone"))
                .singleElement()
                .satisfies(n -> {
                    assertThat(n.owner()).isEqualTo("Tint[]");
                    assertThat(n.packageName()).isEqualTo("com.forja.rn");
                });
    }

    private static String plain(String id) {
        return ".class public " + id + "\n.super Ljava/lang/Object;\n";
    }

    private static String signed(String signature) {
        return "    .annotation system Ldalvik/annotation/Signature;\n        value = { \""
                + signature
                + "\" }\n    .end annotation\n";
    }

    @Test
    void aSignatureHasTheNamesOfNowWithoutDecompiling() {
        String go = USER + "->go(" + SUB + ")I";
        String holder = P + "Holder;";
        String all = holder + "->all()Ljava/util/List;";
        String some = holder + "->some:Ljava/util/List;";
        assertThat(signature(go)).isEqualTo("public int User.go(Sub)");
        assertThat(signature(all)).isEqualTo("public static List<Item> Holder.all()");
        assertThat(signature(some)).isEqualTo("public static List<? extends Item> Holder.some");

        done(SUB, "Screen");
        done(P + "Item;", "Product");
        done(USER, "Client");
        done(go, "open");

        assertThat(signature(SUB)).isEqualTo("public class Screen extends Base");
        assertThat(signature(go)).isEqualTo("public int Client.open(Screen)");
        assertThat(signature(all)).isEqualTo("public static List<Product> Holder.all()");
        assertThat(signature(some)).isEqualTo("public static List<? extends Product> Holder.some");
        assertThat(project.decompiledClasses()).isZero();
    }

    @Test
    void aFieldRenamedBeforeAnythingIsDecompiledShowsInItsClassAndItsUsers() {
        var result = done(FIELD, "counter");

        assertThat(result.name()).isEqualTo("counter");
        assertThat(result.changed()).contains(BASE, USER);
        assertThat(project.decompiledClasses()).isZero();
        assertThat(code(BASE)).contains("public int counter;").contains("this.counter = 1");
        assertThat(code(USER)).contains(".counter");
    }

    @Test
    void aRenameAfterDecompilingReadsTheUsersAgain() {
        assertThat(code(USER)).contains(".f;");
        assertThat(code(BASE)).contains("this.f = 1");

        done(FIELD, "counter");

        assertThat(code(USER)).contains(".counter;").doesNotContain(".f;");
        assertThat(code(BASE)).contains("this.counter = 1");

        done(FIELD, "again");
        assertThat(code(USER)).contains(".again;");
    }

    @Test
    void aSearchDoesNotKeepTheOldCode() {
        var matcher = TextMatcher.compile("counter", false, false, false);
        project.searchText(
                TextMatcher.compile("class", false, false, false), false, 0, 100, () -> {});

        done(FIELD, "counter");

        var found = project.searchText(matcher, false, 0, 100, () -> {});
        assertThat(found.groups()).extracting(g -> g.node().id()).contains(BASE, USER);
    }

    @Test
    void anOverrideFamilyIsRenamedWholeAndCallsThroughTheSubclassFollow() {
        code(USER);
        var result = done(A_SUB, "apply");

        assertThat(result.family()).containsExactly(A);
        assertThat(result.changed()).contains(BASE, SUB, USER);
        assertThat(code(BASE)).contains("void apply()").contains("void a(int");
        assertThat(code(SUB)).contains("void apply()");
        assertThat(code(USER)).contains(".apply()").contains(".a(5)");
        assertThat(name(A)).isEqualTo("apply");

        var back = done(A, null);
        assertThat(back.name()).isEqualTo("a");
        assertThat(code(USER)).contains(".a();");
        assertThat(name(A_SUB)).isEqualTo("a");
    }

    @Test
    void aMethodInheritedAndCalledThroughTheSubclass() {
        assertThat(code(USER)).contains(".a(5)");
        done(A_INT, "put");
        assertThat(code(USER)).contains(".put(5)");
    }

    @Test
    void aFamilyThatLeavesTheApkIsRefused() {
        refused(TASK + "->run()V", "go", "outsideTheApk");
        refused(P + "Deep;->run()V", "go", "outsideTheApk");
        refused(TASK + "->toString()Ljava/lang/String;", "text", "outsideTheApk");
        assertThat(rename(TASK + "->run()V", "go").refused().detail())
                .isEqualTo("java.lang.Runnable");
        assertThat(code(TASK)).contains("void run()");
    }

    @Test
    void aClassRenamesItsConstructorAndEveryWriterOfItsName() {
        code(INDIRECT);
        code(SUB);

        var result = done(BASE, "Root2");

        assertThat(result.changed()).contains(BASE, SUB, USER, INDIRECT, P + "Maker;");
        assertThat(code(BASE)).contains("class Root2");
        assertThat(code(SUB)).contains("extends Root2");
        assertThat(code(INDIRECT)).contains("Root2");
        assertThat(word(code(INDIRECT), "Base")).isFalse();
        assertThat(word(code(SUB), "Base")).isFalse();
        TreeNode pkg =
                project.children("pkg:com.forja.rn").stream()
                        .filter(n -> n.id().equals(BASE))
                        .findFirst()
                        .orElseThrow();
        assertThat(pkg.name()).isEqualTo("Root2");
        assertThat(project.children(BASE)).extracting(TreeNode::name).contains("Root2");

        done(BASE, null);
        assertThat(code(SUB)).contains("extends Base");
        assertThat(name(BASE)).isEqualTo("Base");
    }

    @Test
    void theTreeSortsByTheNewName() {
        done(BASE, "Zzz");
        assertThat(project.children("pkg:com.forja.rn").stream().map(TreeNode::name).toList())
                .endsWith("User", "Zzz");
    }

    @Test
    void anInnerClass() {
        code(OUTER);
        var result = done(INNER, "Reader");

        assertThat(result.changed()).containsExactly(OUTER);
        assertThat(code(OUTER)).contains("class Reader").contains("new Reader(");
        assertThat(project.children(OUTER)).extracting(TreeNode::name).contains("Reader");
    }

    @Test
    void theClassAroundAnInnerClassKeepsItInside() {
        done(OUTER, "Box");
        assertThat(code(OUTER)).contains("class Box").contains("class Inner");
        assertThat(name(INNER)).isEqualTo("Inner");
        var hit =
                hits("read").stream()
                        .filter(h -> h.id().equals(INNER + "->read()I"))
                        .findFirst()
                        .orElseThrow();
        assertThat(hit.owner()).isEqualTo("com.forja.rn.Box.Inner");
    }

    @Test
    void aFieldReadThroughAnAccessorOfTheCompiler() {
        assertThat(code(OUTER)).contains("secret");

        done(SECRET, "hidden");

        assertThat(word(code(OUTER), "secret")).isFalse();
        assertThat(code(OUTER)).contains("int hidden;").contains("Outer.this.hidden");
    }

    @Test
    void backToTheAliasJadxHadGivenNotToTheRawName() {
        String reserved = name(RESERVED);
        String odd = name(ODD);
        assertThat(reserved).isNotEqualTo("do");
        assertThat(odd).isNotEqualTo("א");

        done(RESERVED, "one");
        done(ODD, "two");
        done(RESERVED, "three");
        assertThat(done(RESERVED, null).name()).isEqualTo(reserved);
        assertThat(done(ODD, null).name()).isEqualTo(odd);

        assertThat(code(BASE)).contains(reserved).contains("void " + odd + "()");
        assertThat(name(RESERVED)).isEqualTo(reserved);
        // Twice is nothing to do.
        assertThat(done(ODD, null).changed()).isEmpty();
    }

    @Test
    void anEnumConstantThatJadxNamesAsItDecompilesKeepsTheUsersName() {
        String constant = COLOR + "->a:" + COLOR;
        done(constant, "SCARLET");

        assertThat(code(COLOR)).contains("SCARLET").doesNotContain("RED(");
        assertThat(name(constant)).isEqualTo("SCARLET");
    }

    @Test
    void unicodeNames() {
        done(FIELD, "año");
        done(BASE, "Ωmega");
        assertThat(code(BASE)).contains("class Ωmega").contains("this.año = 1");
    }

    @Test
    void everyReason() {
        refused(FIELD, "", "notAnIdentifier");
        refused(FIELD, "1a", "notAnIdentifier");
        refused(FIELD, "a b", "notAnIdentifier");
        refused(FIELD, "a.b", "notAnIdentifier");
        refused(FIELD, "a​b", "notAnIdentifier");
        refused(FIELD, "a\u0001", "notAnIdentifier");
        refused(FIELD, "א", "notAnIdentifier");
        refused(FIELD, "a".repeat(201), "notAnIdentifier");
        refused(FIELD, "int", "reservedWord");
        refused(FIELD, "null", "reservedWord");
        refused(FIELD, "_", "reservedWord");
        refused(BASE, "record", "reservedWord");
        refused(FIELD, "total", "taken");
        assertThat(rename(FIELD, "total").refused().detail()).isEqualTo(STATIC);
        refused(A, "other", "taken");
        refused(BASE, "Sub", "taken");
        refused(BASE, "zed", "taken");
        refused(INNER, "Other", "taken");
        refused(INNER, "Outer", "taken");
        refused(OUTER, "Inner", "taken");
        refused(BASE + "-><init>()V", "x", "constructor");
        refused(COLOR + "-><clinit>()V", "x", "constructor");
        refused(P + "Nope;", "x", "unknown");
        refused(BASE + "->nope:I", "x", "unknown");
        refused(BASE + "->nope()V", "x", "unknown");
        refused("junk", "x", "unknown");
        refused("", "x", "unknown");
        refused(SUM + "#var:99:99", "x", "unknown");
        refused(SUM + "#arg:7", "x", "unknown");
        refused(SUM + "#arg:x", "x", "unknown");
        refused("junk#var:1:1", "x", "unknown");
        refused("pkg:com.forja", "x", "notRenamable");
        refused("res:", "x", "notRenamable");
        refused("local:12", "x", "notRenamable");
        // A variable's name is a field's name too, and another arity is another method.
        done(FIELD, "other");
        done(A_INT, "other");
        assertThat(code(BASE)).contains("void other(int");
    }

    private List<SymbolHit> hits(String query) {
        return project.searchSymbols(query, 50, () -> {}).hits();
    }

    @Test
    void searchFindsByTheNewAndTheOriginalName() {
        project.symbolCount(); // built before: it changes in place
        done(FIELD, "tally");
        done(BASE, "Ledger");

        assertThat(hits("tally")).extracting(SymbolHit::id).contains(FIELD);
        assertThat(hits("Ledger")).extracting(SymbolHit::id).contains(BASE);
        assertThat(hits("Base"))
                .anySatisfy(h -> {
                    assertThat(h.id()).isEqualTo(BASE);
                    assertThat(h.name()).isEqualTo("Ledger");
                    assertThat(h.byOriginal()).isTrue();
                });
        assertThat(hits("tally").getFirst().owner()).isEqualTo("com.forja.rn.Ledger");
        var grep =
                project.searchNames(TextMatcher.compile("tally", false, false, false), 20, () -> {})
                        .hits();
        assertThat(grep).extracting(SymbolHit::id).containsExactly(FIELD);

        done(FIELD, null);
        assertThat(hits("tally")).extracting(SymbolHit::id).doesNotContain(FIELD);
    }

    @Test
    void idsSmaliAndFridaKeepTheOriginals() {
        done(BASE, "Ledger");
        done(A, "apply");

        assertThat(project.classSmali(BASE).code()).contains("Lcom/forja/rn/Base;");
        assertThat(project.methodSignature(A).name()).isEqualTo("a");
        assertThat(project.methodSignature(A).className()).isEqualTo("com.forja.rn.Base");
        String other = BASE + "->other()V";
        done(other, "nothing");
        assertThat(project.usages(other).classes()).extracting(TreeNode::id).contains(INDIRECT);
        assertThat(project.usagesIn(other, INDIRECT).places()).isNotEmpty();
    }

    // --- Parameters and local variables ----------------------------------------------------------

    /** The renameId of the variable declared as {@code name}, the {@code nth} one. */
    private static String variable(ClassCodeResult code, String method, String name, int nth) {
        return code.annotations().stream()
                .filter(a -> a.declaration() && a.renameId() != null)
                .filter(a -> a.renameId().startsWith(method + "#"))
                .filter(a -> code.code().substring(a.start(), a.end()).equals(name))
                .map(CodeAnnotation::renameId)
                .toList()
                .get(nth);
    }

    private static String shown(ClassCodeResult code, String renameId) {
        return code.annotations().stream()
                .filter(a -> renameId.equals(a.renameId()))
                .map(a -> code.code().substring(a.start(), a.end()))
                .distinct()
                .reduce((a, b) -> a + "," + b)
                .orElse(null);
    }

    @Test
    void parametersAndLocals() {
        ClassCodeResult code = project.classCode(LOCALS);
        String first = variable(code, SUM, "first", 0);
        String second = variable(code, SUM, "second", 0);
        assertThat(first).isEqualTo(SUM + "#arg:0");
        assertThat(second).isEqualTo(SUM + "#arg:1");
        String x0 = variable(code, SUM, "x", 0);
        // Both are x in the bytecode, each in its scope: jadx tells them apart.
        String x1 = variable(code, SUM, "x2", 0);
        assertThat(x0).contains("#var:").isNotEqualTo(x1);
        String wide =
                code.annotations().stream()
                        .filter(a -> a.declaration() && (WIDE + "#arg:1").equals(a.renameId()))
                        .findFirst()
                        .orElseThrow()
                        .renameId();

        var result = done(x1, "product");
        assertThat(result.changed()).containsExactly(LOCALS);
        done(x0, "total");
        done(first, "left");
        done(wide, "amount");

        code = project.classCode(LOCALS);
        assertThat(shown(code, x0)).isEqualTo("total");
        assertThat(shown(code, x1)).isEqualTo("product");
        assertThat(shown(code, first)).isEqualTo("left");
        assertThat(shown(code, wide)).isEqualTo("amount");
        assertThat(code.code()).contains("int sum(int left, int second)").contains("total");

        refused(x0, "product", "taken");
        assertThat(rename(x0, "second").refused().detail()).isEqualTo(second);
        refused(x0, "for", "reservedWord");
        refused(x0, "a-b", "notAnIdentifier");

        assertThat(done(x0, null).name()).isEqualTo("x");
        assertThat(done(first, null).name()).isEqualTo("first");
        code = project.classCode(LOCALS);
        assertThat(shown(code, x0)).isEqualTo("x");
        assertThat(shown(code, x1)).isEqualTo("product");
        assertThat(done(x0, null).changed()).isEmpty();
    }

    // --- Names jadx writes without the bytecode naming them
    // ---------------------------------------

    @Test
    void aTypeThatOnlyASignatureGivesIsReadAgainToo() {
        String item = P + "Item;";
        String caller = P + "Caller;";
        String reader = P + "Reader;";
        assertThat(code(caller)).contains("List<Item>");
        assertThat(code(reader)).contains("Item>");

        var result = done(item, "Thing");

        assertThat(result.changed()).contains(caller, reader);
        assertThat(code(caller)).contains("List<Thing>").doesNotContain("Item");
        assertThat(code(reader)).contains("Thing>").doesNotContain("Item");
    }

    @Test
    void aTypeThatIsOnlyAnArgumentOfTheGenericClassAroundAnother() {
        String user = P + "PartUser;";
        assertThat(code(user)).contains("Crate<Item>.Part");

        assertThat(done(P + "Item;", "Thing").changed()).contains(user);

        assertThat(code(user)).contains("Crate<Thing>.Part").doesNotContain("Item");
    }

    private static final String CONFIG = P + "Config;";
    private static final String COPIES = P + "Copies;";
    private static final String KEYS = P + "Keys;";

    @Test
    void aConstantWrittenByNameWhereItsValueIsCopied() {
        assertThat(code(COPIES)).contains("Config.LIMIT");
        code(USER);
        long decompiled = project.decompiledClasses();

        var result = done(CONFIG + "->LIMIT:I", "CEILING");

        assertThat(result.changed()).containsExactly(CONFIG, COPIES);
        assertThat(project.decompiledClasses()).isEqualTo(decompiled);
        assertThat(code(COPIES)).contains("Config.CEILING");
        assertThat(done(CONFIG + "->LIMIT:I", null).changed()).contains(COPIES);
        assertThat(code(COPIES)).contains("Config.LIMIT");
    }

    @Test
    void theClassOfAConstantIsNamedWhereItsValueIs() {
        assertThat(code(COPIES)).contains("Config.LIMIT");
        assertThat(code(KEYS)).contains("Config.KEY");

        var result = done(CONFIG, "Settings");

        assertThat(result.changed()).containsExactly(CONFIG, COPIES, KEYS);
        assertThat(code(COPIES)).contains("Settings.LIMIT");
        assertThat(code(KEYS)).contains("Settings.KEY");
    }

    @Test
    void aConstantInCodeThatOnlyASearchKept() {
        var limit = TextMatcher.compile("Config.LIMIT", true, false, false);
        assertThat(project.searchText(limit, false, 0, 100, () -> {}).groups())
                .extracting(g -> g.node().id())
                .contains(COPIES);
        assertThat(project.cachedClasses()).isZero();

        var result = done(CONFIG + "->LIMIT:I", "CEILING");

        assertThat(result.changed()).contains(COPIES).doesNotContain(KEYS, USER);
        assertThat(project.searchText(limit, false, 0, 100, () -> {}).groups())
                .extracting(g -> g.node().id())
                .doesNotContain(COPIES);
    }

    // --- renames/set -----------------------------------------------------------------------------

    private static RenameEntry entry(String node, String name) {
        return new RenameEntry(node, name);
    }

    /** What jadx-gui's names could be here (S3-13). */
    @Test
    void namesAreCheckedWithTheirFamilyAndNothingChanges() {
        String before = code(SUB) + code(BASE) + code(LOCALS);
        String x = variable(project.classCode(LOCALS), SUM, "x", 0);

        var checked =
                project.checkRenames(
                                List.of(
                                        entry(A_SUB, "apply"),
                                        entry(BASE, "Ledger"),
                                        entry(x, "kept"),
                                        entry(SUM + "#arg:1", "right"),
                                        entry(P + "Gone;", "x"),
                                        entry(TASK + "->run()V", "x"),
                                        entry(STATIC, "1"),
                                        entry(SUM + "#arg:2", "x"),
                                        entry("pkg:com", "x")),
                                () -> {})
                        .checked();

        assertThat(checked).extracting(RenameCheck::node).startsWith(A_SUB, BASE, x);
        assertThat(checked.get(0).family()).contains(A);
        assertThat(checked)
                .extracting(RenameCheck::reason)
                .containsExactly(
                        null,
                        null,
                        null,
                        null,
                        "unknown",
                        "outsideTheApk",
                        "notAnIdentifier",
                        "unknown",
                        "notRenamable");
        assertThat(code(SUB) + code(BASE) + code(LOCALS)).isEqualTo(before);
    }

    /** jadx-gui may name a parameter by its register: static, and after a long and a this. */
    @Test
    void aParameterGivenAsAVariableIsCheckedAsTheParameter() {
        var checked =
                project.checkRenames(
                                List.of(
                                        entry(SUM + "#var:3:0", "a"),
                                        entry(SUM + "#var:4:0", "b"),
                                        entry(SUM + "#var:4:1", "c"),
                                        entry(WIDE + "#var:4:0", "d"),
                                        entry(WIDE + "#var:6:0", "e")),
                                () -> {})
                        .checked();

        assertThat(checked)
                .extracting(RenameCheck::node)
                .containsExactly(
                        SUM + "#arg:0",
                        SUM + "#arg:1",
                        SUM + "#var:4:1",
                        WIDE + "#arg:0",
                        WIDE + "#arg:1");
    }

    @Test
    void allAtOnceWithWhatCannotBeDoneReported() {
        ClassCodeResult before = project.classCode(LOCALS);
        String x = variable(before, SUM, "x", 0);
        code(USER);
        project.symbolCount();

        var result =
                project.setRenames(
                        List.of(
                                entry(BASE, "Ledger"),
                                entry(FIELD, "tally"),
                                entry(A_SUB, "apply"),
                                entry(x, "kept"),
                                entry(SUM + "#arg:0", "left"),
                                entry(P + "Gone;", "x"),
                                entry(FIELD + "#junk", "x"),
                                entry("", "x"),
                                entry(SUM + "#var:-1:0", "x"),
                                entry(SUM + "#arg:1", "left"),
                                entry(STATIC, "1"),
                                entry(TASK + "->run()V", "x"),
                                entry(BASE + "-><init>()V", "x"),
                                entry(RESERVED, null),
                                entry("pkg:com", "x"),
                                entry(OTHER, "Inner")));

        assertThat(result.refused())
                .containsExactlyInAnyOrder(
                        new RenameRefused(P + "Gone;", "unknown"),
                        new RenameRefused(FIELD + "#junk", "unknown"),
                        new RenameRefused("", "unknown"),
                        new RenameRefused(SUM + "#var:-1:0", "unknown"),
                        new RenameRefused(SUM + "#arg:1", "taken"),
                        new RenameRefused(STATIC, "notAnIdentifier"),
                        new RenameRefused(TASK + "->run()V", "outsideTheApk"),
                        new RenameRefused(BASE + "-><init>()V", "constructor"),
                        new RenameRefused(RESERVED, "notAnIdentifier"),
                        new RenameRefused("pkg:com", "notRenamable"),
                        new RenameRefused(OTHER, "taken"));
        assertThat(code(SUB)).contains("extends Ledger").contains("void apply()");
        assertThat(code(USER)).contains(".tally").contains(".apply()");
        assertThat(shown(project.classCode(LOCALS), x)).isEqualTo("kept");
        assertThat(shown(project.classCode(LOCALS), SUM + "#arg:0")).isEqualTo("left");
        assertThat(hits("tally")).extracting(SymbolHit::id).contains(FIELD);

        // What was there before is replaced, not added to.
        assertThat(project.setRenames(List.of(entry(STATIC, "sum"))).refused()).isEmpty();
        assertThat(code(USER)).contains(".f;").contains(".a();");
        assertThat(name(BASE)).isEqualTo("Base");
        assertThat(name(STATIC)).isEqualTo("sum");
        assertThat(shown(project.classCode(LOCALS), x)).isEqualTo("x");
        assertThat(hits("tally")).isEmpty();
    }

    @Test
    void namesMayBeSwappedButNotShared() {
        assertThat(project.setRenames(List.of(entry(FIELD, "total"), entry(STATIC, "f"))).refused())
                .isEmpty();
        assertThat(name(FIELD)).isEqualTo("total");
        assertThat(name(STATIC)).isEqualTo("f");

        // The second takes the name the first gives up, which the first cannot: both go back.
        var refused =
                project.setRenames(List.of(entry(STATIC, "do1"), entry(FIELD, "do1"))).refused();
        assertThat(refused).containsExactly(new RenameRefused(FIELD, "taken"));
        assertThat(name(FIELD)).isEqualTo("f");
        assertThat(name(STATIC)).isEqualTo("do1");
    }
}
