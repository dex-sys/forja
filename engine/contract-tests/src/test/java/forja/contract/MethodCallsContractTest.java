package forja.contract;

import static forja.contract.ClassCallsContractTest.name;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.CallEdge;
import forja.protocol.CallNode;
import forja.protocol.ClassCallsResult;
import forja.protocol.MethodCallsResult;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.CancellationException;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * The calls around some functions (S2-19): for the fixtures of {@code resources/calls}, the nodes
 * and edges, whole. The expected ones come from reading the smali.
 */
class MethodCallsContractTest {

    private static final String PKG = "Lcom/forja/calls/";
    private static final Runnable NEVER = () -> {};
    private static final List<String> CLASSES = new ArrayList<>();
    private static List<Path> smali;
    private static JadxProject project;

    private static final String OPEN = PKG + "Vault;->open(Ljava/lang/String;)V";

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        Path dir = Path.of(MethodCallsContractTest.class.getResource("/calls").toURI());
        try (var files = Files.list(dir)) {
            smali = files.sorted().toList();
        }
        for (Path file : smali) {
            String header = Files.readAllLines(file).getFirst();
            CLASSES.add(header.substring(header.lastIndexOf(' ') + 1));
        }
        project = fresh();
    }

    @AfterAll
    static void close() {
        project.close();
        // The suite runs in one small heap: a closed project is not held on to.
        project = null;
    }

    private static JadxProject fresh() throws InputException {
        return JadxProject.open(smali, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    private static MethodCallsResult shown(String... ids) {
        return project.methodCalls(List.of(ids), null, false, 0, NEVER);
    }

    private static MethodCallsResult callers(String id) {
        return project.methodCalls(List.of(id), id, true, 100, NEVER);
    }

    private static MethodCallsResult callees(String id) {
        return project.methodCalls(List.of(id), id, false, 100, NEVER);
    }

    // --- The graph, in words ---------------------------------------------------------------------

    private static List<String> names(MethodCallsResult r) {
        return r.nodes().stream().map(n -> name(n)).toList();
    }

    private static String edge(List<CallNode> nodes, CallEdge e) {
        return name(nodes.get(e.from()))
                + (e.kind().equals(CallEdge.CALL) ? " -> " : " => ")
                + name(nodes.get(e.to()))
                + (e.certain() ? "" : ", possible")
                + (e.through() == null ? "" : ", through " + e.through());
    }

    private static List<String> edges(MethodCallsResult r) {
        return r.edges().stream().map(e -> edge(r.nodes(), e)).toList();
    }

    /** {@code callers/callees} of each node. */
    private static List<String> counts(MethodCallsResult r) {
        return r.nodes().stream()
                .map(n -> name(n) + " " + n.callers() + "/" + n.callees())
                .toList();
    }

    // --- One function ----------------------------------------------------------------------------

    @Test
    void aFunctionAloneHasItsCountsAndNoMore() {
        MethodCallsResult r = shown(OPEN);
        assertThat(counts(r)).containsExactly("Vault.open(String) 2/4");
        assertThat(r.edges()).isEmpty();
        assertThat(r.left()).isZero();
        assertThat(r.partial()).isFalse();
    }

    @Test
    void whatItCalls() {
        MethodCallsResult r = callees(OPEN);
        assertThat(names(r))
                .containsExactly(
                        "Vault.open(String)",
                        "Vault.check(String)",
                        "Crypto.encrypt(String)",
                        "Vault.log(String)",
                        "Vault.count(int)");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "Vault.open(String) -> Vault.check(String)",
                        "Vault.open(String) -> Crypto.encrypt(String)",
                        "Vault.open(String) -> Vault.log(String)",
                        "Vault.open(String) -> Vault.count(int)",
                        "Vault.count(int) -> Vault.count(int)");
    }

    @Test
    void whoCallsItFromOtherClassesToo() {
        assertThat(names(callers(OPEN)))
                .containsExactly("Vault.open(String)", "Client.run(Vault)", "Vault.Button.press()");
    }

    @Test
    void aFunctionThatCallsItselfIsNotCountedButItsLineIsDrawn() {
        MethodCallsResult r = shown(PKG + "Vault;->count(I)I");
        assertThat(counts(r)).containsExactly("Vault.count(int) 1/0");
        assertThat(edges(r)).containsExactly("Vault.count(int) -> Vault.count(int)");
        assertThat(callees(PKG + "Vault;->count(I)I").nodes()).hasSize(1);
    }

    @Test
    void thoseThatCallEachOther() {
        assertThat(edges(callees(PKG + "Vault;->ping(I)V")))
                .containsExactlyInAnyOrder(
                        "Vault.ping(int) -> Vault.pong(int)", "Vault.pong(int) -> Vault.ping(int)");
    }

    @Test
    void whoCallsAFunctionOutsideTheApk() {
        MethodCallsResult r = callers("Ljava/lang/String;->length()I");
        assertThat(names(r)).containsExactly("String.length()", "Vault.log(String)");
        assertThat(counts(r)).first().isEqualTo("String.length() 1/0");
        assertThat(r.nodes().getFirst().inApp()).isFalse();
        // And it is the same one that the graph of its caller adds.
        assertThat(callees(PKG + "Vault;->log(Ljava/lang/String;)V").nodes())
                .anyMatch(n -> n.id().equals("Ljava/lang/String;->length()I"));
    }

    // --- Interfaces and parents ------------------------------------------------------------------

    @Test
    void aCallThroughAnInterfaceHasTheNamedOneAndWhatMayRun() {
        MethodCallsResult r = callees(PKG + "Shell;->code(L" + "com/forja/calls/Codec;)V");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "Shell.code(Codec) -> Codec.encode()",
                        "Shell.code(Codec) -> Base64.encode(), possible, through Codec.encode",
                        "Shell.code(Codec) -> Xor.encode(), possible, through Codec.encode",
                        "Codec.encode() => Base64.encode(), possible",
                        "Codec.encode() => Xor.encode(), possible");
        assertThat(names(callers(PKG + "Xor;->encode()V")))
                .containsExactlyInAnyOrder("Xor.encode()", "Shell.code(Codec)", "Codec.encode()");
        assertThat(names(callees(PKG + "Codec;->encode()V")))
                .containsExactlyInAnyOrder("Codec.encode()", "Base64.encode()", "Xor.encode()");
    }

    @Test
    void tooManyImplementationsAreOnlyCounted() {
        MethodCallsResult r = callees(PKG + "Shell;->type(Lcom/forja/calls/Command;)V");
        assertThat(names(r)).containsExactly("Shell.type(Command)", "Command.run()");
        assertThat(r.nodes().getLast().implementations()).isEqualTo(13);
        assertThat(r.nodes().getLast().callees()).isZero();
        assertThat(callers(PKG + "Command7;->run()V").nodes()).hasSize(1);
    }

    /** Its callers cannot be drawn: never "nobody calls it". */
    @Test
    void aFunctionOneOfTooManySaysThatItMayBeCalled() {
        MethodCallsResult r = callers(PKG + "Command7;->run()V");
        assertThat(names(r)).containsExactly("Command7.run()");
        assertThat(r.nodes().getFirst().notes()).containsExactly(CallNode.SHARED);
        assertThat(r.nodes().getFirst().callers()).isZero();
        // Also without its callers opened, by the counting alone, and with nothing read before.
        try (var other = fresh()) {
            var alone =
                    other.methodCalls(List.of(PKG + "Command7;->run()V"), null, false, 0, NEVER);
            assertThat(alone.nodes().getFirst().notes()).containsExactly(CallNode.SHARED);
        } catch (InputException e) {
            throw new AssertionError(e);
        }
        assertThat(shown(PKG + "OnlyOne;->go()V").nodes().getFirst().notes()).isEmpty();
    }

    @Test
    void anInheritedFunctionNamedByTheClassUnder() {
        MethodCallsResult r = shown(PKG + "Dog;->sleep()V");
        assertThat(r.nodes()).extracting(CallNode::id).containsExactly(PKG + "Animal;->sleep()V");
        assertThat(edges(callees(PKG + "Zoo;->hear(Lcom/forja/calls/Animal;)V")))
                .containsExactlyInAnyOrder(
                        "Zoo.hear(Animal) -> Animal.speak(), possible",
                        "Zoo.hear(Animal) -> Dog.speak(), possible, through Animal.speak");
    }

    @Test
    void anAbstractFunctionOfAParent() {
        assertThat(edges(callees(PKG + "Template;->work()V")))
                .containsExactlyInAnyOrder(
                        "Template.work() -> Template.step()",
                        "Template.work() -> Stepper.step(), through Template.step",
                        "Template.step() => Stepper.step()");
    }

    // --- What the compiler adds, and the rest ----------------------------------------------------

    @Test
    void aBridgeIsNotAFunctionOfAGraph() {
        String sort = PKG + "Sorter;->sort(Ljava/lang/Comparable;Ljava/lang/Object;)V";
        assertThat(names(callees(sort)))
                .containsExactlyInAnyOrder(
                        "Sorter.sort(Comparable, Object)",
                        "Rank.compareTo(Rank)",
                        "Comparable.compareTo(Object)");
        assertThat(names(callers(PKG + "Rank;->compareTo(Lcom/forja/calls/Rank;)I")))
                .containsExactly("Rank.compareTo(Rank)", "Sorter.sort(Comparable, Object)");
    }

    @Test
    void aBridgeAskedForIsTheFunctionItStandsFor() {
        String bridge = PKG + "Rank;->compareTo(Ljava/lang/Object;)I";
        assertThat(names(shown(bridge))).containsExactly("Rank.compareTo(Rank)");
        assertThat(names(callers(bridge)))
                .containsExactly("Rank.compareTo(Rank)", "Sorter.sort(Comparable, Object)");
    }

    @Test
    void theBodyOfALambdaLinkedAtRunTimeIsNotLeftOut() {
        assertThat(names(callers(PKG + "Linked;->inside()V")))
                .containsExactly("Linked.inside()", "Linked.lambda$make$0()");
    }

    @Test
    void aSyntheticFunctionThatNothingCallsIsLeftOut() {
        assertThat(names(callers(PKG + "Started;->first()V")))
                .containsExactly("Started.first()", "Started.<clinit>()");
    }

    // --- Opening ---------------------------------------------------------------------------------

    @Test
    void theShownOnesFirstAndInTheirOrderThenTheNewOnesUpToMore() {
        String check = PKG + "Vault;->check(Ljava/lang/String;)Z";
        var r = project.methodCalls(List.of(check, OPEN), OPEN, false, 1, NEVER);
        assertThat(names(r))
                .containsExactly(
                        "Vault.check(String)", "Vault.open(String)", "Crypto.encrypt(String)");
        assertThat(r.left()).isEqualTo(2);
        // Asked again with what it has, the next ones come.
        var ids = r.nodes().stream().map(CallNode::id).toList();
        var next = project.methodCalls(ids, OPEN, false, 25, NEVER);
        assertThat(names(next).subList(3, 5))
                .containsExactly("Vault.log(String)", "Vault.count(int)");
        assertThat(next.left()).isZero();
    }

    @Test
    void theOrderInWhichTheyWereOpenedDoesNotChangeTheCalls() {
        var ids = new ArrayList<>(callees(OPEN).nodes().stream().map(CallNode::id).toList());
        ids.add(PKG + "Client;->run(Lcom/forja/calls/Vault;)V");
        ids.add(PKG + "Vault;->log(I)V");
        Set<String> first = new LinkedHashSet<>(edges(shown(ids.toArray(String[]::new))));
        assertThat(first).hasSize(7);
        var random = new Random(1);
        for (int i = 0; i < 5; i++) {
            Collections.shuffle(ids, random);
            assertThat(edges(shown(ids.toArray(String[]::new))))
                    .containsExactlyInAnyOrderElementsOf(first);
        }
    }

    @Test
    void countsThatTakeTooLongComeLater() throws InputException {
        // A project with nothing read yet, and no time to count in.
        try (var cold = fresh()) {
            var ids = callees(OPEN).nodes().stream().map(CallNode::id).toList();
            var first = cold.methodCalls(ids, null, false, 0, Duration.ZERO, NEVER);
            assertThat(first.nodes()).anyMatch(n -> n.callers() == -1);
            // What is on screen is whole all the same: only counting waits.
            assertThat(first.nodes()).noneMatch(n -> n.callees() == -1);
            assertThat(first.edges()).isEqualTo(shown(ids.toArray(String[]::new)).edges());
            MethodCallsResult later = first;
            for (int i = 0; i < 100; i++) {
                if (later.nodes().stream().noneMatch(n -> n.callers() == -1)) break;
                later = cold.methodCalls(ids, null, false, 0, Duration.ZERO, NEVER);
            }
            assertThat(later.nodes()).isEqualTo(shown(ids.toArray(String[]::new)).nodes());
        }
    }

    @Test
    void idsThatAreNotFunctionsAndACancelledRequest() {
        for (String id :
                List.of(
                        "Vault",
                        PKG + "Vault;",
                        PKG + "Vault;->nope()V",
                        PKG + "Vault;->key:I",
                        "La/B;->broken(",
                        "La/B;->broken(Q)V")) {
            assertThatThrownBy(() -> shown(id)).isInstanceOf(UnknownNodeException.class);
        }
        assertThatThrownBy(() ->
                        project.methodCalls(
                                List.of(OPEN),
                                OPEN,
                                true,
                                25,
                                () -> {
                                    throw new CancellationException();
                                }))
                .isInstanceOf(CancellationException.class);
    }

    // --- One relation ----------------------------------------------------------------------------

    /** Every function that the graphs of the classes show. */
    private static Set<String> everyFunction() {
        Set<String> out = new LinkedHashSet<>();
        for (String cls : CLASSES) {
            project.classCalls(cls, NEVER).nodes().forEach(n -> out.add(n.id()));
        }
        return out;
    }

    @Test
    void eachFunctionItCallsSaysItIsCalledByIt() {
        int pairs = 0;
        for (String from : everyFunction()) {
            for (CallNode to : callees(from).nodes()) {
                if (to.id().equals(from)) continue;
                pairs++;
                assertThat(callers(to.id()).nodes())
                        .as("callers of %s", to.id())
                        .extracting(CallNode::id)
                        .contains(from);
            }
        }
        assertThat(pairs).isGreaterThan(30);
    }

    private static String full(List<CallNode> nodes, CallEdge e) {
        return nodes.get(e.from()).id()
                + " "
                + e.kind()
                + " "
                + nodes.get(e.to()).id()
                + " "
                + e.certain()
                + " "
                + e.through()
                + " "
                + e.places();
    }

    @Test
    void whatTheClassesSayBetweenTwoFunctionsIsWhatTheirGraphSays() {
        Set<String> classes = new LinkedHashSet<>();
        for (String cls : CLASSES) {
            ClassCallsResult r = project.classCalls(cls, NEVER);
            r.edges().forEach(e -> classes.add(full(r.nodes(), e)));
        }
        var all = everyFunction();
        MethodCallsResult r = shown(all.toArray(String[]::new));
        assertThat(r.edges().stream().map(e -> full(r.nodes(), e)))
                .containsExactlyInAnyOrderElementsOf(classes);
    }
}
