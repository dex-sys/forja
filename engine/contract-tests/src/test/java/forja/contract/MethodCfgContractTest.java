package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.android.tools.smali.smali.Smali;
import com.android.tools.smali.smali.SmaliOptions;
import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.NoCodeException;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.FlowBlock;
import forja.protocol.FlowLine;
import forja.protocol.MethodCfgResult;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.Adler32;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The flow graph of a method (S2-16): the blocks and edges of the fixtures of {@code
 * resources/cfg}, whole. The expected ones come from reading the smali.
 */
class MethodCfgContractTest {

    private static final String PKG = "Lcom/forja/cfg/";
    private static final Runnable NEVER = () -> {};
    private static JadxProject project;
    private static List<Path> inputs;

    @TempDir static Path made;

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        inputs = new ArrayList<>(Fixtures.smaliFiles());
        inputs.addAll(smaliIn(resource("/cfg")));
        inputs.addAll(smaliIn(resource("/trace")));
        inputs.addAll(smaliIn(Path.of("src/fixture/smali")));
        inputs.add(manyIfs("ManyIfs", 1_200));
        inputs.add(manyIfs("Huge", 5_000));
        inputs.add(longBlock());
        inputs.add(manyTries());
        project = JadxProject.open(inputs, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
    }

    private static Path resource(String name) throws URISyntaxException {
        return Path.of(MethodCfgContractTest.class.getResource(name).toURI());
    }

    private static List<Path> smaliIn(Path dir) throws IOException {
        try (Stream<Path> files = Files.walk(dir)) {
            return files.filter(p -> p.toString().endsWith(".smali")).sorted().toList();
        }
    }

    /**
     * {@code ifs} times {@code if-eqz p0, :end}: a block each, and the return all of them go to.
     */
    private static Path manyIfs(String name, int ifs) throws IOException {
        var lines = new ArrayList<String>();
        lines.add(".class public " + PKG + name + ";");
        lines.add(".super Ljava/lang/Object;");
        lines.add(".method public static run(I)V");
        lines.add("    .registers 1");
        for (int i = 0; i < ifs; i++) lines.add("    if-eqz p0, :end");
        lines.add("    :end");
        lines.add("    return-void");
        lines.add(".end method");
        return Files.write(made.resolve(name + ".smali"), lines);
    }

    private static Path longBlock() throws IOException {
        var lines = new ArrayList<String>();
        lines.add(".class public " + PKG + "Long;");
        lines.add(".super Ljava/lang/Object;");
        lines.add(".method public static run()V");
        lines.add("    .registers 1");
        for (int i = 0; i < 300; i++) lines.add("    const/4 v0, 0x" + (i % 8));
        lines.add("    return-void");
        lines.add(".end method");
        lines.add(".method public static asks(I)V");
        lines.add("    .registers 2");
        for (int i = 0; i < 300; i++) lines.add("    const/4 v0, 0x" + (i % 8));
        lines.add("    if-eqz p0, :end");
        lines.add("    const/4 v0, 0x0");
        lines.add("    :end");
        lines.add("    return-void");
        lines.add(".end method");
        return Files.write(made.resolve("Long.smali"), lines);
    }

    private static final int TRIES = 60;

    /** 40 methods, more than the graphs kept, of {@link #TRIES} {@code try} each. */
    private static Path manyTries() throws IOException {
        var lines = new ArrayList<String>();
        lines.add(".class public " + PKG + "Tries;");
        lines.add(".super Ljava/lang/Object;");
        for (int m = 0; m < 40; m++) {
            lines.add(".method public static run" + m + "()V");
            lines.add("    .registers 1");
            for (int t = 0; t < TRIES; t++) {
                lines.add("    :start_" + t);
                lines.add("    invoke-static {}, " + PKG + "Tries;->run0()V");
                lines.add("    :end_" + t);
                lines.add(
                        "    .catch Ljava/lang/Error; {:start_%1$d .. :end_%1$d} :to_%1$d"
                                .formatted(t));
                lines.add("    nop");
            }
            lines.add("    return-void");
            for (int t = 0; t < TRIES; t++) {
                lines.add("    :to_" + t);
                lines.add("    return-void");
            }
            lines.add(".end method");
        }
        return Files.write(made.resolve("Tries.smali"), lines);
    }

    // --- The graph, in words ---------------------------------------------------------------------

    private static MethodCfgResult smali(String method) {
        return project.methodCfg(PKG + method, "smali", NEVER);
    }

    private static MethodCfgResult java(String method) {
        return project.methodCfg(PKG + method, "java", NEVER);
    }

    /** {@code @address [exit]: line; line}, a block per string. */
    private static List<String> blocks(MethodCfgResult r) {
        return r.blocks().stream()
                .map(b -> "@" + b.offset() + (b.exit() ? " exit" : "") + ": " + text(b))
                .toList();
    }

    private static String text(FlowBlock b) {
        return String.join("; ", b.lines().stream().map(FlowLine::text).toList());
    }

    /** {@code 0>2 case [1, 2] back}; {@code true} or {@code false} for what an {@code if} says. */
    private static List<String> edges(MethodCfgResult r) {
        return r.edges().stream()
                .map(e ->
                        e.from()
                                + ">"
                                + e.to()
                                + " "
                                + e.kind()
                                + (e.labels().isEmpty() ? "" : " " + e.labels())
                                + (e.back() ? " back" : "")
                                + (e.holds() == null ? "" : " " + e.holds()))
                .toList();
    }

    private static final String LOG =
            "invoke-static {p0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V";

    // --- Shapes ----------------------------------------------------------------------------------

    @Test
    void straightCodeIsOneBlock() {
        var r = smali("Flow;->straight(I)I");
        assertThat(r.methodId()).isEqualTo(PKG + "Flow;->straight(I)I");
        assertThat(r.classId()).isEqualTo(PKG + "Flow;");
        assertThat(r.view()).isEqualTo("smali");
        assertThat(r.left()).isZero();
        assertThat(blocks(r))
                .containsExactly(
                        "@0 exit: add-int/lit8 v0, p0, 0x1; mul-int/lit8 v0, v0, 0x2; return v0");
        assertThat(r.edges()).isEmpty();
    }

    @Test
    void anEmptyMethodIsItsReturn() {
        var r = smali("Flow;->emptyVoid()V");
        assertThat(blocks(r)).containsExactly("@0 exit: return-void");
        assertThat(r.edges()).isEmpty();
    }

    @Test
    void ifAndElseWithTheLabelsOfEachBlock() {
        var r = smali("Flow;->ifElse(I)I");
        String log = "invoke-static {v0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V; ";
        assertThat(blocks(r))
                .containsExactly(
                        "@0: if-ltz p0, :cond_9",
                        "@2: const-string v0, \"positive\"; "
                                + log
                                + "const/4 v0, 0x1; goto :goto_f",
                        "@9: :cond_9; const-string v0, \"negative\"; " + log + "const/4 v0, -0x1",
                        "@15 exit: :goto_f; return v0");
        assertThat(edges(r))
                .containsExactly("0>2 taken true", "0>1 notTaken false", "1>3 next", "2>3 next");
    }

    @Test
    void aLoopGoesBack() {
        var r = smali("Flow;->loop(I)I");
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 2, 4, 11);
        assertThat(edges(r))
                .containsExactly(
                        "0>1 next", "1>3 taken true", "1>2 notTaken false", "2>1 next back");
    }

    @Test
    void nestedLoopsEachGoBack() {
        var r = smali("Flow;->nested(II)I");
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 2, 4, 5, 7, 12, 15);
        assertThat(edges(r))
                .containsExactly(
                        "0>1 next",
                        "1>6 taken true",
                        "1>2 notTaken false",
                        "2>3 next",
                        "3>5 taken true",
                        "3>4 notTaken false",
                        "4>3 next back",
                        "5>1 next back");
    }

    @Test
    void aPackedSwitchJoinsTheCasesOfOneBlock() {
        var r = smali("Flow;->packed(I)I");
        // The nop at 9 aligns the switch's data: it is nobody's code.
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 3, 5, 7);
        assertThat(r.left()).isZero();
        assertThat(edges(r))
                .containsExactly("0>2 case [9, 11, 12]", "0>3 case [10]", "0>1 default");
    }

    @Test
    void aSparseSwitchSortsItsKeysAsNumbers() {
        var r = smali("Flow;->sparse(I)I");
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 3, 4, 5, 8);
        assertThat(edges(r))
                .containsExactly(
                        "0>2 case [1000]",
                        "0>3 case [-5, 100]",
                        "0>4 case [2]",
                        "0>1 default",
                        "1>2 next",
                        "3>2 next",
                        "4>2 next");
    }

    @Test
    void aCaseMayLeadWhereTheSwitchGoesOn() {
        assertThat(edges(smali("Flow;->caseIsDefault(I)V")))
                .containsExactly("0>1 case [0]", "0>1 default");
    }

    @Test
    void bothWaysOfAnIfMayLeadToOneBlock() {
        var r = smali("Flow;->sameWay(I)I");
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 2);
        assertThat(edges(r)).containsExactly("0>1 taken true", "0>1 notTaken false");
    }

    @Test
    void theHandlersOfATryAreReachedFromTheBlocksThatCanThrow() {
        var r = smali("Flow;->guarded(Ljava/lang/String;)I");
        assertThat(blocks(r))
                .containsExactly(
                        "@0: :try_start_0; invoke-virtual {p0}, Ljava/lang/String;->length()I;"
                                + " move-result v0; if-eqz v0, :cond_9",
                        "@6: div-int v0, v0, v0; goto :goto_a",
                        "@9: :cond_9; const/4 v0, 0x5",
                        "@10: :goto_a; " + LOG,
                        "@13 exit: :try_end_d; return v0",
                        "@14 exit: :catch_e; const/4 v0, -0x1; return v0",
                        "@16 exit: :catch_10; const/4 v0, -0x2; return v0",
                        "@18 exit: :catchall_12; move-exception v1; throw v1");
        var caught =
                List.of(
                        "5 exception [java.io.IOException]",
                        "6 exception [java.lang.IllegalStateException]",
                        "7 exception [any]");
        var expected = new ArrayList<String>();
        expected.addAll(List.of("0>2 taken true", "0>1 notTaken false"));
        for (String c : caught) expected.add("0>" + c);
        expected.add("1>3 next");
        for (String c : caught) expected.add("1>" + c);
        // Block 2 is in the try, and a const/4 cannot throw.
        expected.add("2>3 next");
        expected.add("3>4 next");
        for (String c : caught) expected.add("3>" + c);
        assertThat(edges(r)).containsExactlyElementsOf(expected);
    }

    @Test
    void typesThatShareAHandlerAreOneEdge() {
        assertThat(edges(smali("Flow;->shared(Ljava/lang/String;)V")))
                .containsExactly(
                        "0>1 next",
                        "0>1 exception [java.lang.IllegalStateException,"
                                + " java.lang.IllegalArgumentException, any]");
    }

    @Test
    void aHandlerMayCloseALoop() {
        assertThat(edges(smali("Flow;->retry(Ljava/lang/String;)V")))
                .containsExactly("0>1 next", "0>2 exception [any]", "2>0 next back");
    }

    @Test
    void aHandlerNothingCanReachIsDeadCode() {
        var r = smali("Flow;->quiet()V");
        // The try ends a block; only its handler cannot be reached.
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 1, 2);
        assertThat(edges(r)).containsExactly("0>1 next");
    }

    @Test
    void deadCodeIsKeptWithItsLoops() {
        var r = smali("Flow;->dead()I");
        assertThat(blocks(r))
                .containsExactly(
                        "@0 exit: const/4 v0, 0x1; return v0",
                        "@2: :cond_2; :goto_2; add-int/lit8 v0, v0, 0x1; if-eqz v0, :cond_2",
                        "@6: goto :goto_2");
        assertThat(edges(r))
                .containsExactly("1>1 taken back true", "1>2 notTaken false", "2>1 next back");
    }

    @Test
    void deadCodeComesAfterWhatRuns() {
        var r = smali("Flow;->skips()V");
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactly(0, 2, 1);
        assertThat(edges(r)).containsExactly("0>1 next", "2>1 next");
        // A nop that aligns no data is code like any other.
        var nop = smali("Flow;->rests()V");
        assertThat(nop.blocks()).extracting(FlowBlock::offset).containsExactly(0, 2, 1);
        assertThat(text(nop.blocks().getLast())).isEqualTo("nop");
    }

    @Test
    void theDataOfASwitchOrAnArrayAndTheDirectivesAreNotCode() {
        var r = smali("Flow;->data(I)[I");
        assertThat(blocks(r))
                .containsExactly(
                        "@0 exit: const/4 v0, 0x3; new-array v0, v0, [I; fill-array-data v0,"
                                + " :array_a; const-string v1, \"a \\\" # :no\\n.line 1\";"
                                + " return-object v0");
        assertThat(r.edges()).isEmpty();
    }

    @Test
    void anOverloadHasItsOwnGraph() {
        assertThat(blocks(smali("Flow;->over(I)I"))).containsExactly("@0 exit: return p0");
        assertThat(smali("Flow;->over(Ljava/lang/String;)I").blocks()).hasSize(3);
    }

    @Test
    void aMethodOfAnInnerClassIsNotTheOneOfTheSameNameOutside() {
        var inner = smali("Outer$Inner;->twice(I)I");
        assertThat(inner.classId()).isEqualTo(PKG + "Outer;");
        assertThat(inner.blocks()).hasSize(3);
        assertThat(text(inner.blocks().get(1))).isEqualTo("mul-int/lit8 v0, p0, 0x2; return v0");
        assertThat(blocks(smali("Outer;->twice(I)I")))
                .containsExactly("@0 exit: add-int v0, p0, p0; return v0");
    }

    // --- No graph --------------------------------------------------------------------------------

    @Test
    void abstractAndNativeMethodsHaveNoCode() {
        for (String view : List.of("java", "smali")) {
            for (String method : List.of("missing()V", "gone()V")) {
                assertThatThrownBy(
                                () -> project.methodCfg(PKG + "Abstract;->" + method, view, NEVER))
                        .isInstanceOf(NoCodeException.class)
                        .hasMessage("It has no code.");
            }
        }
    }

    /** jadx writes a lambda's class where it is made, and the tree does not list it. */
    @Test
    void aClassJadxLeavesOutOfTheTreeHasItsGraphsToo() {
        String hidden = PKG + "Lambdas$$ExternalSyntheticLambda0;";
        assertThatThrownBy(() -> project.classSmali(hidden))
                .isInstanceOf(UnknownNodeException.class);
        assertThat(project.classSmali(PKG + "Lambdas;").code()).contains(".class public final");
        var r = project.methodCfg(hidden + "->run()V", "smali", NEVER);
        // The listed class that holds it: its code is where the positions are.
        assertThat(r.classId()).isEqualTo(PKG + "Lambdas;");
        assertThat(blocks(r))
                .containsExactly(
                        "@0 exit: const-string v0, \"external\"; invoke-static {v0},"
                                + " Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V; return-void");
        var java = project.methodCfg(hidden + "->run()V", "java", NEVER);
        String code = project.classCode(java.classId()).code();
        for (FlowLine line : java.blocks().getFirst().lines()) {
            assertThat(
                            line.view().equals("java")
                                    ? code
                                    : project.classSmali(java.classId()).code())
                    .contains(line.text());
        }
    }

    @Test
    void unknownMethodsAreRejected() {
        for (String id :
                List.of(PKG + "Flow;->nope()V", PKG + "Flow;", PKG + "Nope;->a()V", "nothing")) {
            assertThatThrownBy(() -> project.methodCfg(id, "smali", NEVER))
                    .as(id)
                    .isInstanceOf(UnknownNodeException.class);
        }
    }

    @Test
    void aJumpOutOfTheMethodHasNoGraph(@TempDir Path dir) throws Exception {
        try (var broken = broken(dir, "goto :end", (bytes, at) -> bytes.put(at + 7, (byte) 100))) {
            for (String view : List.of("java", "smali")) {
                assertThatThrownBy(() -> broken.methodCfg(PKG + "Broken;->run()V", view, NEVER))
                        .as(view)
                        .isInstanceOf(NoCodeException.class)
                        .hasMessage("Its bytecode cannot be read.");
            }
        }
    }

    /** As an app that fights its analysis does: baksmali writes a nop, and says what was there. */
    @Test
    void aCallToAMethodTheDexDoesNotHaveIsShownAsSmaliShowsIt(@TempDir Path dir) throws Exception {
        String call = "invoke-static {}, " + PKG + "Broken;->run()V";
        try (var broken = broken(dir, call, (bytes, at) -> bytes.putShort(at + 8, (short) -1))) {
            var r = broken.methodCfg(PKG + "Broken;->run()V", "smali", NEVER);
            assertThat(blocks(r))
                    .containsExactly(
                            "@0 exit: const v0, 0xbadf00d; #Invalid reference;"
                                    + " #invoke-static {}, method@65535; nop; return-void");
        }
    }

    /** A dex of one method, {@code const v0, 0x0badf00d} and {@code then}, with a byte changed. */
    private static JadxProject broken(Path dir, String then, BiConsumer<ByteBuffer, Integer> patch)
            throws Exception {
        Path smali =
                Files.write(
                        dir.resolve("Broken.smali"),
                        List.of(
                                ".class public " + PKG + "Broken;",
                                ".super Ljava/lang/Object;",
                                ".method public static run()V",
                                "    .registers 1",
                                "    const v0, 0x0badf00d",
                                "    " + then,
                                "    :end",
                                "    return-void",
                                ".end method"));
        Path dex = dir.resolve("classes.dex");
        var options = new SmaliOptions();
        options.outputDexFile = dex.toString();
        assertThat(Smali.assemble(options, List.of(smali.toString()))).isTrue();
        ByteBuffer bytes = ByteBuffer.wrap(Files.readAllBytes(dex)).order(ByteOrder.LITTLE_ENDIAN);
        int at = 0; // const v0, 0x0badf00d
        while (bytes.getShort(at) != 0x14 || bytes.getInt(at + 2) != 0x0badf00d) at += 2;
        patch.accept(bytes, at);
        var sum = new Adler32();
        sum.update(bytes.array(), 12, bytes.capacity() - 12);
        bytes.putInt(8, (int) sum.getValue());
        Files.write(dex, bytes.array());
        return JadxProject.open(List.of(dex), JadxProject.Options.defaults(), OpenListener.NONE);
    }

    /** Dex 040 allows them, and an obfuscator may use them: the smali has them in backticks. */
    @Test
    void namesWithSpacesHaveTheirGraphs(@TempDir Path dir) throws Exception {
        String odd = "Lcom/forja\u00a0x/A\u2003B;";
        String quoted = "Lcom/`forja\u00a0x`/`A\u2003B`;";
        Path smali =
                Files.write(
                        dir.resolve("Odd.smali"),
                        List.of(
                                ".class public " + quoted,
                                ".super Ljava/lang/Object;",
                                ".method public static `not run`([[" + quoted + "I)V",
                                "    .registers 3",
                                "    const/4 v0, 0x1",
                                "    return-void",
                                ".end method",
                                ".method public static run([[" + quoted + "I)V",
                                "    .registers 3",
                                "    const/4 v0, 0x2",
                                "    return-void",
                                ".end method"));
        Path dex = dir.resolve("classes.dex");
        var options = new SmaliOptions();
        options.apiLevel = 30;
        options.outputDexFile = dex.toString();
        assertThat(Smali.assemble(options, List.of(smali.toString()))).isTrue();
        try (var p =
                JadxProject.open(List.of(dex), JadxProject.Options.defaults(), OpenListener.NONE)) {
            String args = "([[" + odd + "I)V";
            assertThat(blocks(p.methodCfg(odd + "->not run" + args, "smali", NEVER)))
                    .containsExactly("@0 exit: const/4 v0, 0x1; return-void");
            assertThat(blocks(p.methodCfg(odd + "->run" + args, "smali", NEVER)))
                    .containsExactly("@0 exit: const/4 v0, 0x2; return-void");
        }
    }

    /** jadx's reader of a method's {@code try} blocks moves as it reads, and it is one for all. */
    @Test
    void severalAtOnceDoNotMixTheirTries() throws Exception {
        var expected = new ArrayList<MethodCfgResult>();
        for (int m = 0; m < 40; m++) expected.add(smali("Tries;->run" + m + "()V"));
        assertThat(expected.getFirst().edges())
                .filteredOn(e -> e.kind().equals("exception"))
                .hasSize(TRIES);
        int threads = 4;
        var together = new CyclicBarrier(threads);
        try (var pool = Executors.newFixedThreadPool(threads)) {
            var all = new ArrayList<Future<?>>();
            for (int t = 0; t < threads; t++) {
                all.add(
                        pool.submit(() -> {
                            for (int i = 0; i < 400; i++) {
                                together.await(10, TimeUnit.SECONDS);
                                var r = smali("Tries;->run" + i % 40 + "()V");
                                // Not isEqualTo: it would print them whole.
                                assertThat(r.equals(expected.get(i % 40)))
                                        .as("graph %s, %s edges", i, r.edges().size())
                                        .isTrue();
                            }
                            return null;
                        }));
            }
            for (var one : all) one.get(60, TimeUnit.SECONDS);
        }
    }

    // --- Limits ----------------------------------------------------------------------------------

    @Test
    void aBigMethodKeepsTheBlocksNearestToTheEntry() {
        var r = smali("ManyIfs;->run(I)V");
        assertThat(r.left()).isEqualTo(201);
        // The return is one step from the entry: it stays, and the last ifs do not.
        var offsets = new ArrayList<Integer>();
        for (int i = 0; i < 999; i++) offsets.add(2 * i);
        offsets.add(2_400);
        assertThat(r.blocks()).extracting(FlowBlock::offset).containsExactlyElementsOf(offsets);
        var expected = new ArrayList<String>();
        for (int i = 0; i < 999; i++) {
            expected.add(i + ">999 taken true");
            if (i < 998) expected.add(i + ">" + (i + 1) + " notTaken false");
        }
        assertThat(edges(r)).containsExactlyElementsOf(expected);
    }

    @Test
    void thousandsOfBlocksAreAnsweredSoon() {
        long start = System.nanoTime();
        var r = smali("Huge;->run(I)V");
        long millis = (System.nanoTime() - start) / 1_000_000;
        System.out.println("method/cfg of 5,001 blocks: " + millis + " ms");
        assertThat(r.blocks()).hasSize(1_000);
        assertThat(r.left()).isEqualTo(4_001);
        assertThat(millis).isLessThan(2_000);
    }

    @Test
    void aVeryLongBlockIsCut() {
        var block = smali("Long;->run()V").blocks().getFirst();
        assertThat(block.lines()).hasSize(200);
        assertThat(block.more()).isEqualTo(101);
        assertThat(block.exit()).isTrue();
    }

    @Test
    void aConditionThatWasCutSaysNeitherYesNorNo() {
        var r = smali("Long;->asks(I)V");
        assertThat(r.blocks().getFirst().more()).isEqualTo(101);
        assertThat(edges(r)).containsExactly("0>2 taken", "0>1 notTaken", "1>2 next");
    }

    // --- Java ------------------------------------------------------------------------------------

    /** The view and the lines of each block. */
    private static List<String> lines(MethodCfgResult r) {
        return r.blocks().stream()
                .map(b ->
                        String.join(
                                " | ",
                                b.lines().stream()
                                        .map(l -> l.view().charAt(0) + " " + l.text())
                                        .toList()))
                .toList();
    }

    @Test
    void eachLineOfJavaIsInTheBlockOfItsInstructions() {
        var r = java("Flow;->ifElse(I)I");
        assertThat(r.view()).isEqualTo("java");
        assertThat(lines(r))
                .containsExactly(
                        "j if (i >= 0) {",
                        "j log(\"positive\"); | j return 1;",
                        "j log(\"negative\");",
                        "j return -1;");
        // The bytecode jumps to what follows the if: there the Java condition is false.
        assertThat(edges(r))
                .containsExactly("0>2 taken false", "0>1 notTaken true", "1>3 next", "2>3 next");

        assertThat(lines(java("Flow;->loop(I)I")))
                .containsExactly(
                        "j int iAdd = 0;",
                        "j for (int i2 = 0; i2 < i; i2++) {",
                        "j iAdd = add(iAdd, i2);",
                        "j return iAdd;");
    }

    @Test
    void aBlockWithNoLineOfItsOwnShowsItsSmali() {
        var r = java("Flow;->guarded(Ljava/lang/String;)I");
        assertThat(lines(r).subList(0, 5))
                .containsExactly(
                        "j try { | j int length = str.length();",
                        "s div-int v0, v0, v0 | s goto :goto_a",
                        "s :cond_9 | s const/4 v0, 0x5",
                        "j log(str);",
                        "j return i;");
    }

    @Test
    void theJavaOfAnInnerClassAndOfAnOverload() {
        assertThat(lines(java("Outer$Inner;->twice(I)I")))
                .containsExactly("j if (i >= 0) {", "j return i * 2;", "j return 0;");
        assertThat(lines(java("Outer;->twice(I)I"))).containsExactly("j return i + i;");
        assertThat(lines(java("Flow;->over(Ljava/lang/String;)I")))
                .containsExactly("j if (str == null) {", "j return 0;", "j return str.length();");
    }

    @Test
    void theBodyOfALambdaIsNotTheCodeOfWhoMakesIt() {
        // Its addresses, 0, 6 and 13, are also those of make(): they are of another method.
        assertThat(project.classCode(PKG + "Lambdas;").code()).contains("return () -> {");
        assertThat(lines(java("Lambdas;->make(Z)Ljava/lang/Runnable;")))
                .containsExactly("j if (z) {", "j return () -> {", "j return null;");
        // jadx writes no method for it: all smali.
        assertThat(java("Lambdas;->lambda$make$0()V").blocks())
                .flatExtracting(FlowBlock::lines)
                .extracting(FlowLine::view)
                .containsOnly("smali");
    }

    @Test
    void anAnonymousClassInsideIsNotTheCodeOfWhoMakesIt() {
        assertThat(lines(java("Lambdas;->task(Z)Ljava/lang/Runnable;")))
                .containsExactly(
                        "j if (z) {",
                        "j return new Runnable() { // from class: com.forja.cfg.Lambdas.1",
                        "j return null;");
        assertThat(lines(java("Lambdas$1;->run()V"))).containsExactly("j Flow.log(\"tick\");");
    }

    // --- What an if says
    // ---------------------------------------------------------------------------

    private static final String CONDITIONS = "Conditions;->";

    @Test
    void aJumpToTheElseIsWhereTheJavaConditionIsFalse() {
        var r = java(CONDITIONS + "choose(I)V");
        assertThat(lines(r))
                .containsExactly("j if (i >= 0) {", "j yes();", "j no();", "j after();");
        assertThat(edges(r))
                .containsExactly("0>2 taken false", "0>1 notTaken true", "1>3 next", "2>3 next");
        assertThat(edges(smali(CONDITIONS + "choose(I)V")))
                .containsExactly("0>2 taken true", "0>1 notTaken false", "1>3 next", "2>3 next");
    }

    @Test
    void aWhileLoopAndAnIfThatGoesBackToIt() {
        var r = java(CONDITIONS + "drain(Ljava/util/Iterator;)V");
        assertThat(lines(r))
                .containsExactly(
                        "j while (it.hasNext()) {",
                        "j if (it.next() != null) {",
                        "j yes();",
                        "j after();");
        assertThat(edges(r))
                .containsExactly(
                        "0>3 taken false",
                        "0>1 notTaken true",
                        "1>0 taken back false",
                        "1>2 notTaken true",
                        "2>0 next back");
    }

    @Test
    void aForLoop() {
        assertThat(edges(java("Flow;->loop(I)I")))
                .containsExactly(
                        "0>1 next", "1>3 taken false", "1>2 notTaken true", "2>1 next back");
    }

    @Test
    void theFirstConditionOfAnAndFailsOnItsWayOut() {
        var r = java(CONDITIONS + "both(ZZ)V");
        assertThat(lines(r))
                .containsExactly(
                        "j if (z && z2) {", "s if-eqz p1, :cond_7", "j yes();", "j after();");
        // The first condition being true says nothing of both; the second is shown in smali.
        assertThat(edges(r))
                .containsExactly(
                        "0>3 taken false",
                        "0>1 notTaken",
                        "1>3 taken true",
                        "1>2 notTaken false",
                        "2>3 next");
    }

    @Test
    void theFirstConditionOfAnOrHoldsOnItsWayIn() {
        var r = java(CONDITIONS + "either(ZZ)V");
        assertThat(lines(r).getFirst()).isEqualTo("j if (z || z2) {");
        assertThat(edges(r))
                .containsExactly(
                        "0>2 taken true",
                        "0>1 notTaken",
                        "1>3 taken true",
                        "1>2 notTaken false",
                        "2>3 next");
    }

    @Test
    void anIfWithNothingInItSaysNothing() {
        var r = java("Flow;->sameWay(I)I");
        assertThat(lines(r)).containsExactly("j if (i != 0) {", "j return i;");
        assertThat(edges(r)).containsExactly("0>1 taken", "0>1 notTaken");
    }

    /** A wrong "yes" is worse than none. */
    @Test
    void aReturnJadxCopiesIntoAnIfDoesNotSayWhereTheWayLands() {
        var r = java(CONDITIONS + "early(ZZZ)V");
        assertThat(project.classCode(r.classId()).code()).contains("return;");
        assertThat(lines(r).getFirst()).isEqualTo("j if (z) {");
        assertThat(edges(r)).contains("0>1 notTaken").anyMatch(e -> e.matches("0>\\d+ taken"));
    }

    @Test
    void codeJadxWritesTwiceDoesNotSayWhereTheWayLands() {
        var r = java(CONDITIONS + "copied(ZZZ)V");
        String code = project.classCode(r.classId()).code();
        assertThat(lines(r).getFirst()).isEqualTo("j if (z) {");
        var target = r.blocks().get(r.edges().getFirst().to()).lines();
        assertThat(target).filteredOn(l -> l.text().equals("no();")).hasSize(2);
        assertThat(edges(r).subList(0, 2))
                .allMatch(e -> !e.endsWith("true") && !e.endsWith("false"));
    }

    /** Of code written twice, one copy inside, the other way being surely out leaves one answer. */
    @Test
    void aCopyInsideTheBodyIsTheYesWhenTheOtherWayIsOut() {
        var r = java(CONDITIONS + "either(ZZZ)V");
        int at = at(r, "if (z2) {");
        var inner = edges(r).stream().filter(e -> e.startsWith(at + ">")).toList();
        assertThat(inner).hasSize(2);
        assertThat(inner.get(0)).endsWith("taken false");
        assertThat(inner.get(1)).endsWith("notTaken true");
    }

    @Test
    void aConditionWrittenTwiceInOneBlockSaysNothing() {
        var r = java(CONDITIONS + "twice(ZZZ)V");
        int at = at(r, "if (z3) {");
        assertThat(r.blocks().get(at).lines())
                .filteredOn(l -> l.text().equals("if (z3) {"))
                .hasSize(2);
        assertThat(r.edges())
                .filteredOn(e -> e.from() == at)
                .hasSize(2)
                .allMatch(e -> e.holds() == null);
    }

    @Test
    void theOpeningOfADoIsNotACondition() {
        var r = java(CONDITIONS + "again(Ljava/lang/Object;)V");
        int at = at(r, "do {");
        assertThat(r.blocks().get(at).lines().getLast().text()).isEqualTo("do {");
        assertThat(r.edges())
                .filteredOn(e -> e.from() == at)
                .hasSize(2)
                .allMatch(e -> e.holds() == null);
    }

    @Test
    void theEarlyReturnOfAnIfIsStillItsYes() {
        var r = java(CONDITIONS + "guard(Ljava/lang/String;)V");
        assertThat(lines(r).getFirst()).isEqualTo("j if (str == null) {");
        assertThat(edges(r).subList(0, 2)).containsExactly("0>2 taken false", "0>1 notTaken true");
    }

    /** The first block that shows this line. */
    private static int at(MethodCfgResult r, String text) {
        for (int b = 0; b < r.blocks().size(); b++) {
            if (r.blocks().get(b).lines().stream().anyMatch(l -> l.text().equals(text))) return b;
        }
        throw new AssertionError("no block shows " + text);
    }

    @Test
    void aBlockThatShowsNoConditionSaysNothing() {
        // jadx writes a ternary: the last line of the block of the if is the call before it.
        var r = java(CONDITIONS + "pick(Z)I");
        assertThat(lines(r).getFirst()).isEqualTo("j yes();");
        assertThat(edges(r)).startsWith("0>2 taken", "0>1 notTaken");
        // A ternary with no mark of its own: all smali, and the jump's condition.
        assertThat(edges(java(CONDITIONS + "bump(ZI)I")))
                .startsWith("0>2 taken true", "0>1 notTaken false");
    }

    // --- Whatever the method ---------------------------------------------------------------------

    private static final Pattern BLOCKS =
            Pattern.compile(
                    "(?ms)^[ \\t]*\\.(annotation|packed-switch|sparse-switch|array-data)\\b.*?"
                            + "^[ \\t]*\\.end \\1[ \\t]*$");

    /** A nop right before the data of a switch or an array, which it aligns. */
    private static final Pattern PADDING =
            Pattern.compile(
                    "(?m)^[ \\t]*nop[ \\t]*\\n(?=(?:[ \\t]*(?::\\w+)?[ \\t]*\\n)*"
                            + "[ \\t]*\\.(?:packed-switch|sparse-switch|array-data)\\b)");

    /** The methods of every class as {@code class/smali} writes them: id and body. */
    private static List<String[]> methods() throws IOException {
        var out = new ArrayList<String[]>();
        var seen = new java.util.HashSet<String>();
        var declared = Pattern.compile("(?m)^\\.class .*?(L[^ ;]+;)\\s*$");
        var method =
                Pattern.compile(
                        "(?ms)^\\.method [^\\n]*?([^ \\n]+\\([^\\n]*)\\n(.*?)^\\.end method");
        for (Path input : inputs) {
            var id = declared.matcher(Files.readString(input));
            if (!id.find()) continue;
            String smali;
            try {
                smali = project.classSmali(id.group(1)).code();
            } catch (UnknownNodeException e) {
                continue; // one the tree does not list: it comes with the class that holds it
            }
            // Every class of that text: its top-level class, the inner ones and the hidden ones.
            var classes = declared.matcher(smali);
            while (classes.find()) {
                if (!seen.add(classes.group(1))) continue;
                int next = smali.indexOf("\n.class ", classes.end());
                var m =
                        method.matcher(smali)
                                .region(classes.end(), next < 0 ? smali.length() : next);
                while (m.find()) {
                    String of = classes.group(1) + "->" + m.group(1).strip();
                    out.add(new String[] {of, m.group(2)});
                }
            }
        }
        return out;
    }

    private static List<String> instructions(String body) {
        return BLOCKS.matcher(PADDING.matcher(body).replaceAll(""))
                .replaceAll("")
                .lines()
                .map(String::strip)
                .filter(l -> !l.isEmpty() && ".:#".indexOf(l.charAt(0)) < 0)
                .toList();
    }

    @Test
    void everyInstructionOfEveryMethodIsInOneBlockAndItsTextIsWhereItSays() throws IOException {
        int graphs = 0;
        for (String[] method : methods()) {
            List<String> expected = instructions(method[1]);
            if (expected.isEmpty()) continue; // abstract and native
            var r = project.methodCfg(method[0], "smali", NEVER);
            String smali = project.classSmali(r.classId()).code();
            var j = project.methodCfg(method[0], "java", NEVER);
            String code = project.classCode(j.classId()).code();
            for (var result : List.of(r, j)) {
                for (FlowBlock b : result.blocks()) {
                    for (FlowLine l : b.lines()) {
                        String of = l.view().equals("java") ? code : smali;
                        assertThat(of.startsWith(l.text(), l.start()))
                                .as("%s: %s", method[0], l)
                                .isTrue();
                    }
                }
            }
            graphs++;
            if (r.left() > 0 || r.blocks().stream().anyMatch(b -> b.more() > 0)) continue;
            var listed =
                    r.blocks().stream()
                            .sorted(Comparator.comparingInt(FlowBlock::offset))
                            .flatMap(b -> b.lines().stream())
                            .map(FlowLine::text)
                            .filter(t -> !t.startsWith(":"))
                            .toList();
            assertThat(listed).as(method[0]).containsExactlyElementsOf(expected);
        }
        System.out.println("method/cfg checked on " + graphs + " methods");
        assertThat(graphs).isGreaterThan(200);
    }

    // --- Kept and cancelled ----------------------------------------------------------------------

    @Test
    void theLastGraphsAreKept() throws IOException {
        var first = smali("Flow;->straight(I)I");
        assertThat(smali("Flow;->straight(I)I")).isSameAs(first);
        assertThat(java("Flow;->straight(I)I").view()).isEqualTo("java");
        methods().stream()
                .filter(m -> !instructions(m[1]).isEmpty())
                .limit(40)
                .forEach(m -> project.methodCfg(m[0], "smali", NEVER));
        assertThat(smali("Flow;->straight(I)I")).isNotSameAs(first).isEqualTo(first);
    }

    @Test
    void aCancelledRequestLeavesNothingBehind() {
        Runnable cancelled =
                () -> {
                    throw new CancellationException();
                };
        String id = PKG + "Flow;->nested(II)I";
        for (int after = 0; after < 3; after++) {
            int[] left = {after};
            Runnable later =
                    () -> {
                        if (left[0]-- == 0) cancelled.run();
                    };
            assertThatThrownBy(() -> project.methodCfg(id, "java", later))
                    .as("at step %s", after)
                    .isInstanceOf(CancellationException.class);
        }
        assertThat(project.methodCfg(id, "java", NEVER).blocks()).hasSize(7);
    }
}
