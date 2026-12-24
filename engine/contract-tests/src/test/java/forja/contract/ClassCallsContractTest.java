package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.CallEdge;
import forja.protocol.CallNode;
import forja.protocol.ClassCallsResult;
import forja.protocol.TracePoint;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The calls of and to the functions of a class (S2-18): for the fixtures of {@code
 * resources/calls}, the nodes and edges, whole. The expected ones come from reading the smali.
 */
class ClassCallsContractTest {

    private static final String PKG = "Lcom/forja/calls/";
    private static final Runnable NEVER = () -> {};
    private static JadxProject project;
    private static final List<String> CLASSES = new ArrayList<>();

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        Path dir = Path.of(ClassCallsContractTest.class.getResource("/calls").toURI());
        List<Path> smali;
        try (var files = Files.list(dir)) {
            smali = files.sorted().toList();
        }
        for (Path file : smali) {
            String header = Files.readAllLines(file).getFirst();
            CLASSES.add(header.substring(header.lastIndexOf(' ') + 1));
        }
        project = JadxProject.open(smali, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
        // The suite runs in one small heap: a closed project is not held on to.
        project = null;
    }

    private static ClassCallsResult calls(String cls) {
        return project.classCalls(PKG + cls + ";", NEVER);
    }

    // --- The graph, in words ---------------------------------------------------------------------

    static String name(CallNode n) {
        String short_ =
                n.kind().equals("constructor") ? "new " + n.owner() : n.owner() + "." + n.name();
        return short_ + n.params();
    }

    /** {@code Vault.open(String)}, and what is said of it. */
    private static List<String> nodes(ClassCallsResult r) {
        return r.nodes().stream()
                .map(n ->
                        name(n)
                                + (n.library() ? ", library" : "")
                                + (n.inApp() ? "" : ", outside")
                                + (n.implementations() > 0
                                        ? ", runs one of " + n.implementations()
                                        : "")
                                + n.notes().stream()
                                        .map(c -> ", " + c)
                                        .collect(Collectors.joining()))
                .toList();
    }

    /** {@code a -> b}, {@code a => b} for an implementation; possible and through if they are. */
    private static List<String> edges(ClassCallsResult r) {
        return r.edges().stream().map(e -> edge(r, e)).toList();
    }

    private static String edge(ClassCallsResult r, CallEdge e) {
        return name(r.nodes().get(e.from()))
                + (e.kind().equals(CallEdge.CALL) ? " -> " : " => ")
                + name(r.nodes().get(e.to()))
                + (e.certain() ? "" : ", possible")
                + (e.through() == null ? "" : ", through " + e.through());
    }

    // --- A class ---------------------------------------------------------------------------------

    @Test
    void theFunctionsOfTheClassInTheOrderOfItsCodeAndThenTheOthers() {
        ClassCallsResult r = calls("Vault");
        assertThat(r.classId()).isEqualTo(PKG + "Vault;");
        assertThat(r.left()).isZero();
        assertThat(r.partial()).isFalse();
        // The order of the dex: static and private ones, then the rest, by name.
        assertThat(nodes(r))
                .containsExactly(
                        "Vault.<clinit>()",
                        "new Vault()",
                        "Vault.setUp()",
                        "Vault.byName(Method), reflection",
                        "Vault.check(String)",
                        "Vault.count(int)",
                        "Vault.getName()",
                        "Vault.log(int)",
                        "Vault.log(String)",
                        "Vault.nativeHash(), native",
                        "Vault.open(String)",
                        "Vault.ping(int)",
                        "Vault.pong(int)",
                        "Vault.send()",
                        "Vault.toString(), outsideCaller",
                        "Crypto.prepare()",
                        "Crypto.encrypt(String)",
                        "String.equals(Object), library, outside",
                        "String.length(), library, outside",
                        "new Client(), library",
                        "Client.send(), library",
                        "Client.run(Vault)",
                        "Vault.Button.press()");
    }

    @Test
    void theCallsOfTheClassAndToIt() {
        assertThat(edges(calls("Vault")))
                .containsExactlyInAnyOrder(
                        "Vault.<clinit>() -> Crypto.prepare()",
                        "new Vault() -> Vault.setUp()",
                        "Vault.setUp() -> Crypto.encrypt(String)",
                        "Vault.check(String) -> String.equals(Object)",
                        "Vault.count(int) -> Vault.count(int)",
                        "Vault.log(String) -> String.length()",
                        "Vault.log(String) -> Vault.log(int)",
                        "Vault.open(String) -> Vault.check(String)",
                        "Vault.open(String) -> Crypto.encrypt(String)",
                        "Vault.open(String) -> Vault.log(String)",
                        "Vault.open(String) -> Vault.count(int)",
                        "Vault.ping(int) -> Vault.pong(int)",
                        "Vault.pong(int) -> Vault.ping(int)",
                        "Vault.send() -> new Client()",
                        "Vault.send() -> Client.send()",
                        "Vault.toString() -> Vault.getName()",
                        "Vault.Button.press() -> Vault.open(String)",
                        "Client.run(Vault) -> Vault.open(String)",
                        "Client.run(Vault) -> Vault.nativeHash()");
    }

    @Test
    void theSameCallTwiceIsOneEdgeWithBothPlaces() {
        ClassCallsResult r = calls("Vault");
        CallEdge e =
                r.edges().stream()
                        .filter(x ->
                                edge(r, x).equals("Vault.open(String) -> Crypto.encrypt(String)"))
                        .findFirst()
                        .orElseThrow();
        String open = PKG + "Vault;->open(Ljava/lang/String;)V";
        assertThat(e.places()).extracting(TracePoint::methodId).containsOnly(open);
        assertThat(e.places()).extracting(TracePoint::offset).containsExactly(3, 6);
        // And the place is one trace/place knows.
        assertThat(project.tracePlace(e.places().getFirst()).place().text()).contains("encrypt");
    }

    @Test
    void aNestedClassCallingBackIsAnotherClass() {
        ClassCallsResult r = calls("Vault$Button");
        assertThat(edges(r)).containsExactly("Vault.Button.press() -> Vault.open(String)");
        assertThat(r.nodes().getLast().classId()).isEqualTo(PKG + "Vault;");
        assertThat(r.nodes().getFirst().classId()).isEqualTo(PKG + "Vault$Button;");
    }

    // --- Interfaces and parents ------------------------------------------------------------------

    @Test
    void aCallThroughAnInterfaceMayRunEachImplementation() {
        assertThat(edges(calls("Shell")))
                .containsExactlyInAnyOrder(
                        "Shell.code(Codec) -> Base64.encode(), possible, through Codec.encode",
                        "Shell.code(Codec) -> Xor.encode(), possible, through Codec.encode",
                        "Shell.single(Single) -> OnlyOne.go(), through Single.go",
                        "Shell.type(Command) -> Command.run(), possible");
        CallNode run =
                calls("Shell").nodes().stream()
                        .filter(n -> n.id().equals(PKG + "Command;->run()V"))
                        .findFirst()
                        .orElseThrow();
        assertThat(run.implementations()).isEqualTo(13);
        assertThat(run.notes()).containsExactly(CallNode.ABSTRACT);
    }

    @Test
    void anImplementationSeesWhoCallsItThroughTheInterface() {
        assertThat(edges(calls("Xor")))
                .containsExactly(
                        "Shell.code(Codec) -> Xor.encode(), possible, through Codec.encode");
    }

    @Test
    void anAbstractFunctionIsCalledByWhoNamesItAndRunsItsImplementations() {
        ClassCallsResult r = calls("Codec");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "Shell.code(Codec) -> Codec.encode()",
                        "Codec.encode() => Base64.encode(), possible",
                        "Codec.encode() => Xor.encode(), possible");
        assertThat(edges(calls("Single")))
                .containsExactlyInAnyOrder(
                        "Shell.single(Single) -> Single.go()", "Single.go() => OnlyOne.go()");
    }

    @Test
    void tooManyImplementationsAreOnlyCounted() {
        ClassCallsResult r = calls("Command");
        assertThat(edges(r)).containsExactly("Shell.type(Command) -> Command.run(), possible");
        assertThat(r.nodes().getFirst().implementations()).isEqualTo(13);
        // None of the thirteen is said to be called for sure by it.
        assertThat(edges(calls("Command7"))).isEmpty();
    }

    @Test
    void aFunctionOneOfTooManySaysThatItMayBeCalled() {
        // Shell.type calls Command.run, and 13 classes answer: none is drawn as called by it.
        ClassCallsResult r = calls("Command7");
        assertThat(edges(r)).isEmpty();
        assertThat(nodes(r)).contains("Command7.run(), shared");
        // A few are drawn, and there is nothing to add.
        assertThat(nodes(calls("OnlyOne"))).contains("OnlyOne.go()");
    }

    @Test
    void aFunctionWhoseCallsTheLimitLeftOutSaysSo(@TempDir Path dir) throws Exception {
        var many = new StringBuilder(".class public La/Many;\n.super Ljava/lang/Object;\n");
        var hub = new StringBuilder(".class public La/Hub;\n.super Ljava/lang/Object;\n");
        hub.append(".method static all()V\n.registers 0\n");
        for (int i = 0; i < 1_500; i++) {
            many.append(
                    ".method static m%d()V\n.registers 0\nreturn-void\n.end method\n".formatted(i));
            hub.append("invoke-static {}, La/Many;->m%d()V\n".formatted(i));
        }
        hub.append("return-void\n.end method\n");
        for (String name : List.of("one", "none")) {
            hub.append(
                    ".method static %s()V\n.registers 0\nreturn-void\n.end method\n"
                            .formatted(name));
        }
        String rare =
                """
                .class public La/Rare;
                .super Ljava/lang/Object;
                .method static call()V
                .registers 0
                invoke-static {}, La/Hub;->one()V
                return-void
                .end method
                """;
        var files = new ArrayList<Path>();
        for (String text : List.of(many.toString(), hub.toString(), rare)) {
            files.add(Files.writeString(dir.resolve(files.size() + ".smali"), text));
        }
        try (var big = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE)) {
            ClassCallsResult r = big.classCalls("La/Hub;", NEVER);
            assertThat(r.nodes()).hasSize(1_500);
            assertThat(r.left()).isEqualTo(4);
            assertThat(r.nodes().subList(0, 3))
                    .extracting(CallNode::name, CallNode::notes)
                    .containsExactly(
                            tuple("all", List.of("cut")),
                            tuple("none", List.of()),
                            tuple("one", List.of("cut")));
        }
    }

    /** The app goes to the declaration of any of them, also of a class jadx writes in another. */
    @Test
    void theDeclarationOfAFunctionIsAPlace() {
        String hidden = PKG + "Hidden$$ExternalSyntheticLambda0;";
        ClassCallsResult r = calls("Hidden");
        assertThat(r.nodes()).extracting(CallNode::classId).contains(hidden);
        assertThatThrownBy(() -> project.classCode(hidden))
                .isInstanceOf(UnknownNodeException.class);
        // Written as a lambda, in the class that uses it.
        var close =
                project.tracePlace(new TracePoint(hidden + "->close()V", TracePoint.DECLARATION));
        assertThat(close.classId()).isEqualTo(PKG + "Hidden;");
        assertThat(close.view()).isEqualTo("java");
        assertThat(close.place().text()).isEqualTo("public final void close() {");
        assertThat(close.place().from()).isEqualTo("public final void ".length());
        for (String cls : CLASSES) {
            for (CallNode n : project.classCalls(cls, NEVER).nodes()) {
                if (!n.inApp()) continue;
                var at = project.tracePlace(new TracePoint(n.id(), TracePoint.DECLARATION));
                String name =
                        switch (n.kind()) {
                            case "constructor" -> at.view().equals("java") ? n.name() : "<init>";
                            case "initializer" -> at.view().equals("java") ? "static" : "<clinit>";
                            default -> n.name();
                        };
                assertThat(at.place().text()).as(n.id() + " in " + at.view()).contains(name);
            }
        }
    }

    @Test
    void aCallThroughTheParentAndAnInheritedFunction() {
        assertThat(edges(calls("Zoo")))
                .containsExactlyInAnyOrder(
                        "Zoo.hear(Animal) -> Animal.speak(), possible",
                        "Zoo.hear(Animal) -> Dog.speak(), possible, through Animal.speak",
                        "Zoo.rest(Dog) -> Animal.sleep()");
    }

    @Test
    void aClassCallingItsOwnAbstractFunction() {
        assertThat(edges(calls("Template")))
                .containsExactlyInAnyOrder(
                        "Template.work() -> Template.step()",
                        "Template.work() -> Stepper.step(), through Template.step",
                        "Template.step() => Stepper.step()",
                        "new Stepper() -> new Template()");
    }

    // --- What the compiler adds, and the rest ----------------------------------------------------

    @Test
    void aBridgeIsNeverSeen() {
        ClassCallsResult r = calls("Rank");
        assertThat(nodes(r))
                .containsExactly(
                        "new Rank()",
                        "Rank.compareTo(Rank), outsideCaller",
                        "Sorter.sort(Comparable, Object)");
        assertThat(edges(r))
                .containsExactly(
                        "Sorter.sort(Comparable, Object) -> Rank.compareTo(Rank), possible, through"
                                + " Comparable.compareTo");
        // From the other side, the library's own may run too.
        assertThat(edges(calls("Sorter")))
                .containsExactlyInAnyOrder(
                        "Sorter.sort(Comparable, Object) -> Rank.compareTo(Rank), possible, through"
                                + " Comparable.compareTo",
                        "Sorter.sort(Comparable, Object) -> Comparable.compareTo(Object),"
                                + " possible");
    }

    @Test
    void anInitializerRunsByItselfEvenWhenTheCompilerAddedIt() {
        ClassCallsResult r = calls("Started");
        assertThat(nodes(r)).containsExactly("Started.<clinit>()", "Started.first()");
        assertThat(edges(r)).containsExactly("Started.<clinit>() -> Started.first()");
    }

    @Test
    void theSuperOfEveryConstructorIsLeftOutButNotAnObjectOfItsOwn() {
        assertThat(edges(calls("Alone"))).isEmpty();
        assertThat(nodes(calls("Alone"))).containsExactly("Alone.hidden()");
        assertThat(edges(calls("Lock"))).containsExactly("Lock.lock() -> new Object()");
    }

    @Test
    void anImplementationOfAndroidsInterfaceSaysSo() {
        assertThat(nodes(calls("Task"))).containsExactly("new Task()", "Task.run(), outsideCaller");
    }

    // --- Both ways are one -----------------------------------------------------------------------

    /**
     * What a class's view says a function of it calls in another class, that one's view says of who
     * calls it, and no more. The calls that only name an abstract function are left out: they are
     * to it in its class, and to what runs in the caller's.
     */
    @Test
    void whoCallsAndWhatIsCalledAgree() {
        Set<String> out = new LinkedHashSet<>(); // as the caller's class sees it
        Set<String> in = new LinkedHashSet<>(); // as the called one's
        for (String cls : CLASSES) {
            ClassCallsResult r = project.classCalls(cls, NEVER);
            for (CallEdge e : r.edges()) {
                if (!e.kind().equals(CallEdge.CALL)) continue;
                CallNode from = r.nodes().get(e.from());
                CallNode to = r.nodes().get(e.to());
                if (!to.inApp()) continue;
                String pair = from.id() + " " + to.id() + " " + e.certain() + " " + e.through();
                boolean naming =
                        to.notes().contains(CallNode.ABSTRACT) && to.implementations() == 0;
                if (naming) continue;
                if (from.classId().equals(cls)) out.add(pair);
                if (to.classId().equals(cls)) in.add(pair);
            }
        }
        assertThat(out).isNotEmpty();
        assertThat(in).containsExactlyInAnyOrderElementsOf(out);
    }

    @Test
    void theSameAskedAgainIsTheSame() {
        assertThat(calls("Vault")).isEqualTo(calls("Vault"));
    }

    @Test
    void aClassThatIsNotThereAndACancelledRequest() {
        assertThatThrownBy(() -> project.classCalls("Lnot/There;", NEVER))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.classCalls("Vault", NEVER))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() ->
                        project.classCalls(
                                PKG + "Vault;",
                                () -> {
                                    throw new CancellationException();
                                }))
                .isInstanceOf(CancellationException.class);
    }
}
