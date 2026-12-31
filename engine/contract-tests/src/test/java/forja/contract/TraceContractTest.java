package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.android.tools.smali.smali.Smali;
import com.android.tools.smali.smali.SmaliOptions;
import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.adapter.UnknownTraceException;
import forja.protocol.ClassCallsResult;
import forja.protocol.ClassCodeResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.NodeKind;
import forja.protocol.TraceEdge;
import forja.protocol.TraceNode;
import forja.protocol.TracePlaceResult;
import forja.protocol.TraceResult;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.function.BiConsumer;
import java.util.stream.Collectors;
import java.util.zip.Adler32;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The trace of a value (S3-16): the graph of each fixture of {@code resources/trace}, whole. The
 * expected ones come from reading the smali: a node or an edge too many is as wrong as one missing.
 */
class TraceContractTest {

    private static final String PKG = "Lcom/forja/trace/";
    private static final Runnable NEVER = () -> {};
    private static final int LIMIT = 100;
    private static JadxProject project;

    @TempDir static Path made;

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        Path dir = Path.of(TraceContractTest.class.getResource("/trace").toURI());
        try (var files = Files.list(dir)) {
            List<Path> smali = new ArrayList<>(files.sorted().toList());
            smali.addAll(commands());
            smali.addAll(tasks());
            smali.addAll(subscribers());
            smali.add(spans());
            project = JadxProject.open(smali, JadxProject.Options.defaults(), OpenListener.NONE);
        }
    }

    /** An interface with more implementations than a trace follows, and who calls it. */
    private static List<Path> commands() throws IOException {
        String type = PKG + "Command;";
        String run = "run(Ljava/lang/String;)V";
        List<Path> out = new ArrayList<>();
        out.add(
                smali(
                        "Command",
                        ".class public interface abstract " + type,
                        ".super Ljava/lang/Object;",
                        ".method public abstract " + run,
                        ".end method"));
        out.add(
                smali(
                        "Shell",
                        ".class public " + PKG + "Shell;",
                        ".super Ljava/lang/Object;",
                        ".method public static type(" + type + "Ljava/lang/String;)V",
                        "    .registers 2",
                        "    invoke-interface {p0, p1}, " + type + "->" + run,
                        "    return-void",
                        ".end method"));
        for (int i = 1; i <= 13; i++) {
            String name = "Command" + i;
            out.add(
                    smali(
                            name,
                            ".class public " + PKG + name + ";",
                            ".super Ljava/lang/Object;",
                            ".implements " + type,
                            ".method public " + run,
                            "    .registers 2",
                            "    return-void",
                            ".end method"));
        }
        return out;
    }

    /** More classes that Android may run than a trace follows. */
    private static List<Path> tasks() throws IOException {
        List<Path> out = new ArrayList<>();
        for (int i = 1; i <= 13; i++) {
            out.add(
                    smali(
                            "Task" + i,
                            ".class public " + PKG + "Task" + i + ";",
                            ".super Ljava/lang/Object;",
                            ".implements Ljava/lang/Runnable;",
                            ".method public run()V",
                            "    .registers 1",
                            "    return-void",
                            ".end method"));
        }
        return out;
    }

    /** A text of the app's own. */
    private static Path spans() throws IOException {
        return smali(
                "Spans",
                ".class public " + PKG + "Spans;",
                ".super Ljava/lang/Object;",
                ".implements Landroid/text/Spannable;",
                ".method public setSpan(Ljava/lang/Object;III)V",
                "    .registers 5",
                "    return-void",
                ".end method");
    }

    /** A library that comes with the app: its callback declares nothing, it inherits it. */
    private static List<Path> subscribers() throws IOException {
        String next = "onNext(Ljava/lang/Object;)V";
        return List.of(
                smali(
                        "Subscriber",
                        ".class public interface abstract Lio/reactivex/Subscriber;",
                        ".super Ljava/lang/Object;",
                        ".method public abstract " + next,
                        ".end method"),
                smali(
                        "FlowSubscriber",
                        ".class public interface abstract Lio/reactivex/FlowSubscriber;",
                        ".super Ljava/lang/Object;",
                        ".implements Lio/reactivex/Subscriber;"),
                smali(
                        "Flow",
                        ".class public Lio/reactivex/Flow;",
                        ".super Ljava/lang/Object;",
                        ".method public static"
                                + " give(Ljava/lang/String;Lio/reactivex/FlowSubscriber;)V",
                        "    .registers 2",
                        "    return-void",
                        ".end method"),
                smali(
                        "Ours",
                        ".class public " + PKG + "Ours;",
                        ".super Ljava/lang/Object;",
                        ".implements Lio/reactivex/FlowSubscriber;",
                        ".method public " + next,
                        "    .registers 2",
                        "    return-void",
                        ".end method"));
    }

    private static Path smali(String name, String... lines) throws IOException {
        return Files.write(made.resolve(name + ".smali"), List.of(lines));
    }

    @AfterAll
    static void close() {
        project.close();
    }

    // --- Where a trace starts --------------------------------------------------------------------

    private static ClassCodeResult code(String cls) {
        return project.classCode(PKG + cls + ";");
    }

    /** Where {@code method} is declared, among the annotations. */
    private static int declaration(ClassCodeResult code, String method) {
        String id = code.classId() + "->" + method;
        for (int i = 0; i < code.annotations().size(); i++) {
            CodeAnnotation a = code.annotations().get(i);
            if (a.declaration() && a.nodeId().equals(id)) return i;
        }
        throw new AssertionError("Not in the code: " + id + "\n" + code.code());
    }

    /** Parameter {@code n}, from 1, of {@code method}, as the user would pick it. */
    private static TraceResult parameter(String cls, String method, int n) {
        ClassCodeResult code = code(cls);
        return start(code, declared(code, method, n), LIMIT);
    }

    private static CodeAnnotation declared(ClassCodeResult code, String method, int n) {
        return code.annotations().stream()
                .skip(declaration(code, method))
                .filter(a -> a.declaration() && a.kind().equals(NodeKind.LOCAL))
                .skip(n - 1)
                .findFirst()
                .orElseThrow();
    }

    /** What the call to {@code called} in {@code method} returns. */
    private static TraceResult call(String cls, String method, String called) {
        ClassCodeResult code = code(cls);
        for (int i = declaration(code, method) + 1; ; i++) {
            CodeAnnotation a = code.annotations().get(i);
            if (!a.declaration() && a.nodeId().endsWith("->" + called)) {
                return start(code, a, LIMIT);
            }
        }
    }

    private static TraceResult field(String cls, String field) {
        ClassCodeResult code = code(cls);
        return start(code, code.annotations().get(declaration(code, field)), LIMIT);
    }

    private static TraceResult start(ClassCodeResult code, CodeAnnotation at, int limit) {
        return whole(project.startTrace(code.classId(), at.nodeId(), at.start(), limit, NEVER));
    }

    /** The first variable of {@code method} whose name begins so: jadx makes them up. */
    private static TraceResult variable(String cls, String method, String name) {
        ClassCodeResult code = code(cls);
        for (int i = declaration(code, method) + 1; ; i++) {
            CodeAnnotation a = code.annotations().get(i);
            if (a.declaration()
                    && a.kind().equals(NodeKind.LOCAL)
                    && code.code().startsWith(name, a.start())) {
                return start(code, a, LIMIT);
            }
        }
    }

    /** What the function named at {@code at}, with no annotation, returns. */
    private static TraceResult start(ClassCodeResult code, int at) {
        return whole(project.startTrace(code.classId(), null, at, LIMIT, NEVER));
    }

    private static TraceResult whole(TraceResult first) {
        TraceResult r = first;
        while (!r.done()) r = project.continueTrace(r.trace(), NEVER);
        project.closeTrace(r.trace());
        return r;
    }

    // --- The graph, in words ---------------------------------------------------------------------

    private static String name(TraceNode n) {
        return n.kind().equals(TraceNode.CONSTRUCTOR)
                ? "new " + n.owner()
                : n.owner() + "." + n.name();
    }

    /** {@code Direct.start, the start}; {@code String.trim, library}; and why it was cut. */
    private static List<String> nodes(TraceResult r) {
        return r.nodes().stream()
                .map(n ->
                        name(n)
                                + (n.origin() ? ", the start" : "")
                                + (n.library() ? ", library" : "")
                                + n.cuts().stream()
                                        .map(c -> ", " + c.why() + " " + c.count())
                                        .collect(Collectors.joining()))
                .toList();
    }

    /**
     * {@code a -> b: argument 1}, and {@code possible} if it is not certain. {@code >} was found
     * following where the value goes, {@code <} where it comes from.
     */
    private static List<String> edges(TraceResult r) {
        return r.edges().stream().map(e -> edge(r, e)).toList();
    }

    private static String edge(TraceResult r, TraceEdge e) {
        String how =
                switch (e.way()) {
                    case TraceEdge.ARGUMENT -> "argument " + e.arg();
                    case TraceEdge.FIELD -> "field " + e.field();
                    default -> e.way();
                };
        return (e.behind() ? "<" : "")
                + (e.ahead() ? "> " : " ")
                + name(r.nodes().get(e.from()))
                + " -> "
                + name(r.nodes().get(e.to()))
                + ": "
                + how
                + (e.certain() ? "" : ", possible");
    }

    // --- Arguments and results -------------------------------------------------------------------

    @Test
    void theFunctionsAValueGoesThroughAndNoOther() {
        // unrelated(), nothing() and count() are called on the way, without the value.
        TraceResult r = parameter("Direct", "start(Ljava/lang/String;Ljava/lang/String;)V", 2);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Direct.start, the start",
                        "Direct.first",
                        "Direct.middle",
                        "Direct.end",
                        "Direct.last");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Direct.first -> Direct.start: argument 2",
                        "> Direct.start -> Direct.middle: argument 1",
                        "> Direct.middle -> Direct.end: argument 1",
                        "> Direct.end -> Direct.middle: return",
                        "> Direct.middle -> Direct.start: return",
                        "> Direct.start -> Direct.last: argument 1");
    }

    @Test
    void whatAFunctionReturnsGoesOnThroughTheOneThatWrapsIt() {
        TraceResult r = field("Accessed", "data:Ljava/lang/String;");
        assertThat(edges(r))
                .contains(
                        "> Accessed.plain -> Accessed.wrapped: return",
                        "> Accessed.access$getData$p -> Accessed.Inner.kept: return");
    }

    @Test
    void whatIsReturnedThroughAFunctionOfTheCompiler() {
        // Decompiling the class makes jadx forget that access$build calls build, and who calls it.
        assertThat(code("Accessed").code()).contains("return Accessed.this.build();");
        TraceResult r = variable("Accessed", "build()Ljava/lang/String;", "str");
        assertThat(nodes(r))
                .contains("Accessed.build, the start", "Accessed.access$build")
                .anyMatch(n -> n.startsWith("Accessed.Inner.built"));
        assertThat(edges(r))
                .contains(
                        "> Accessed.build -> Accessed.access$build: return",
                        "> Accessed.access$build -> Accessed.Inner.built: return");
    }

    @Test
    void theCallsOfAClassHaveTheFunctionsOfTheCompilerToo() {
        code("Accessed");
        ClassCallsResult r = project.classCalls(PKG + "Accessed;", NEVER);
        assertThat(r.edges())
                .extracting(
                        e -> r.nodes().get(e.from()).name() + " " + r.nodes().get(e.to()).name())
                .contains("access$build build", "built access$build", "kept access$getData$p");
    }

    @Test
    void whoCallsAFunctionThroughOneOfTheCompiler() {
        code("Accessed");
        String build = PKG + "Accessed;->build()Ljava/lang/String;";
        String access = PKG + "Accessed;->access$build(" + PKG + "Accessed;)Ljava/lang/String;";
        assertThat(project.methodCalls(List.of(build), build, true, 100, NEVER).nodes())
                .extracting(n -> n.name())
                .containsExactly("build", "access$build");
        assertThat(project.methodCalls(List.of(access), access, true, 100, NEVER).nodes())
                .extracting(n -> n.name())
                .containsExactly("access$build", "built");
    }

    @Test
    void theOtherParameterGoesElsewhere() {
        TraceResult r = parameter("Direct", "start(Ljava/lang/String;Ljava/lang/String;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Direct.start, the start",
                        "Direct.first",
                        "Direct.unrelated",
                        "Direct.last");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Direct.first -> Direct.start: argument 1",
                        "> Direct.start -> Direct.unrelated: argument 1",
                        "> Direct.unrelated -> Direct.last: argument 1");
    }

    @Test
    void aFunctionThatCallsItself() {
        TraceResult r = parameter("Cycles", "down(Ljava/lang/String;I)Ljava/lang/String;", 1);
        assertThat(nodes(r)).containsExactly("Cycles.down, the start");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "<> Cycles.down -> Cycles.down: argument 1",
                        "> Cycles.down -> Cycles.down: return");
    }

    @Test
    void twoFunctionsThatCallEachOther() {
        TraceResult r = parameter("Cycles", "ping(Ljava/lang/String;I)V", 1);
        assertThat(nodes(r)).containsExactlyInAnyOrder("Cycles.ping, the start", "Cycles.pong");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "<> Cycles.ping -> Cycles.pong: argument 2",
                        "<> Cycles.pong -> Cycles.ping: argument 1");
    }

    @Test
    void anOverloadIsAFunctionOfItsOwn() {
        TraceResult r = parameter("Overloads", "start(Ljava/lang/String;J)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Overloads.start, the start, noCallers 1", "Overloads.put");
        assertThat(r.nodes().get(1).params()).isEqualTo("(long, String)");
        // The long before it takes two registers and is one argument.
        assertThat(edges(r)).containsExactly("> Overloads.start -> Overloads.put: argument 2");
    }

    @Test
    void whatAFunctionReturnsGoesBackToWhoGaveItTheValue() {
        // same() is called by other() too, which has nothing to do with this value.
        TraceResult r = call("Callers", "mine()V", "make()Ljava/lang/String;");
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Callers.mine, the start",
                        "Callers.make",
                        "Callers.same",
                        "Callers.mineOnly");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Callers.make -> Callers.mine: return",
                        "> Callers.mine -> Callers.same: argument 1",
                        "> Callers.same -> Callers.mine: return",
                        "> Callers.mine -> Callers.mineOnly: argument 1");
    }

    @Test
    void aParameterComesFromEveryCallerAndItsResultGoesToAll() {
        TraceResult r = parameter("Callers", "same(Ljava/lang/String;)Ljava/lang/String;", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Callers.same, the start",
                        "Callers.mine",
                        "Callers.other, noCallers 1",
                        "Callers.make",
                        "Callers.mineOnly",
                        "Callers.otherOnly");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Callers.mine -> Callers.same: argument 1",
                        "< Callers.other -> Callers.same: argument 1",
                        "< Callers.make -> Callers.mine: return",
                        "> Callers.same -> Callers.mine: return",
                        "> Callers.same -> Callers.other: return",
                        "> Callers.mine -> Callers.mineOnly: argument 1",
                        "> Callers.other -> Callers.otherOnly: argument 1");
    }

    @Test
    void aRegisterUsedAgainIsAnotherValue() {
        TraceResult r = parameter("Registers", "start(Ljava/lang/String;Z)V", 1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Registers.start -> Registers.first: argument 1",
                        "> Registers.start -> Registers.second: argument 1");
    }

    @Test
    void aVariableDeclaredApartIsNotTheParameter() {
        TraceResult r = variable("Locals", "apart(Ljava/lang/String;)V", "i");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Locals.amount -> Locals.apart: return",
                        "< String.hashCode -> Locals.apart: return",
                        "> Locals.apart -> Locals.sink: argument 1");
    }

    @Test
    void aVariableGivenItsValueInAConditionIsNotWhatItsRegisterHeldBefore() {
        TraceResult r = variable("Locals", "within(I)V", "str");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Locals.text -> Locals.within: return",
                        "< Locals.name -> Locals.within: return",
                        "> Locals.within -> Locals.show: argument 1");
        assertThat(nodes(r)).contains("Locals.within, the start");
    }

    @Test
    void whatIsAddedToAVariableIsItsValueToo() {
        for (String method : List.of("adds", "steps")) {
            assertThat(edges(variable("Locals", method + "()V", "i")))
                    .containsExactlyInAnyOrder(
                            "< Locals.amount -> Locals." + method + ": return",
                            "> Locals." + method + " -> Locals.other: argument 1");
        }
    }

    @Test
    void bothOperandsOfASumGoOn() {
        for (int n : new int[] {1, 2}) {
            assertThat(edges(parameter("Locals", "sum(II)V", n)))
                    .containsExactly("> Locals.sum -> Locals.sink: argument 1");
        }
    }

    @Test
    void aJumpMayLandWhereNothingIsDone() {
        TraceResult sink = parameter("Locals", "sink(I)V", 1);
        assertThat(edges(sink))
                .contains("< String.length -> Locals.nops: return")
                .contains("< Locals.nops -> Locals.sink: argument 1");
    }

    @Test
    void anExceptionLeavesTheValueAsItWas() {
        // If fresh() throws, the handler still has the parameter; first() gets the fresh one.
        TraceResult r = parameter("Registers", "caught(Ljava/lang/String;)V", 1);
        assertThat(edges(r)).containsExactly("> Registers.caught -> Registers.second: argument 1");
    }

    // --- Fields ----------------------------------------------------------------------------------

    @Test
    void aFieldTakesTheValueToThoseWhoReadIt() {
        // `only` is written here and nowhere else; `shared`, in reset() too.
        TraceResult r = parameter("Fields", "<init>(Ljava/lang/String;Ljava/lang/String;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "new Fields, the start",
                        "Fields.make, noCallers 1",
                        "Fields.readOnly",
                        "Fields.sink",
                        "Fields.readShared, noCallers 1");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Fields.make -> new Fields: argument 1",
                        "> new Fields -> Fields.readOnly: field only",
                        "> Fields.readOnly -> Fields.sink: argument 1",
                        "> new Fields -> Fields.readShared: field shared, possible");
    }

    @Test
    void ofTwoCallsWithOneNameTheOnePicked() {
        // twice(twice(x)): the outer one is written first and runs last.
        ClassCodeResult code = code("Nested");
        int outer = code.code().indexOf("twice(twice(");
        assertThat(outer).as(code.code()).isPositive();
        String id = PKG + "Nested;->twice(Ljava/lang/String;)Ljava/lang/String;";
        TraceResult last = whole(project.startTrace(code.classId(), id, outer, LIMIT, NEVER));
        assertThat(edges(last))
                .containsExactlyInAnyOrder(
                        "< Nested.twice -> Nested.start: return",
                        "< Nested.start -> Nested.twice: argument 1",
                        "> Nested.start -> Nested.sink: argument 1");
        TraceResult first = whole(project.startTrace(code.classId(), id, outer + 6, LIMIT, NEVER));
        assertThat(edges(first))
                .containsExactlyInAnyOrder(
                        "<> Nested.twice -> Nested.start: return",
                        "<> Nested.start -> Nested.twice: argument 1",
                        "> Nested.start -> Nested.sink: argument 1");
    }

    @Test
    void aTraceMayStartInAField() {
        TraceResult r = field("Fields", "untouched:Ljava/lang/String;");
        assertThat(r.nodes().getFirst().kind()).isEqualTo(TraceNode.FIELD);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Fields.untouched, the start",
                        "new Fields",
                        "Fields.make",
                        "Fields.readUntouched",
                        "Fields.sink");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< Fields.make -> new Fields: argument 2",
                        "< new Fields -> Fields.untouched: field untouched",
                        "> Fields.untouched -> Fields.readUntouched: field untouched",
                        "> Fields.readUntouched -> Fields.sink: argument 1");
    }

    @Test
    void aFinishedTraceAskedForMoreHasTheNamesOfNow() {
        ClassCodeResult code = code("Direct");
        String method = "start(Ljava/lang/String;Ljava/lang/String;)V";
        CodeAnnotation at = declared(code, method, 2);
        TraceResult before =
                project.startTrace(code.classId(), at.nodeId(), at.start(), LIMIT, NEVER);
        while (!before.done()) before = project.continueTrace(before.trace(), NEVER);
        TraceNode middle =
                before.nodes().stream()
                        .filter(n -> n.name().equals("middle"))
                        .findFirst()
                        .orElseThrow();
        try {
            assertThat(project.rename(middle.id(), "between").refused()).isNull();
            TraceResult after = project.continueTrace(before.trace(), NEVER);
            assertThat(after.done()).isTrue();
            assertThat(nodes(after)).contains("Direct.between").doesNotContain("Direct.middle");
            assertThat(after.nodes().stream().map(TraceNode::id).toList())
                    .isEqualTo(before.nodes().stream().map(TraceNode::id).toList());
            assertThat(after.edges().stream().map(e -> List.of(e.from(), e.to(), e.way())).toList())
                    .isEqualTo(
                            before.edges().stream()
                                    .map(e -> List.of(e.from(), e.to(), e.way()))
                                    .toList());
        } finally {
            project.rename(middle.id(), null);
            project.closeTrace(before.trace());
        }
    }

    // --- Which function answers a call -----------------------------------------------------------

    @Test
    void anInterfaceWithOneImplementationIsCertain() {
        TraceResult r =
                parameter("Dispatch", "byPort(Lcom/forja/trace/Port;Ljava/lang/String;)V", 2);
        assertThat(edges(r)).containsExactly("> Dispatch.byPort -> OnlyPort.send: argument 1");
    }

    @Test
    void severalThatMayAnswerArePossible() {
        TraceResult r =
                parameter("Dispatch", "byParent(Lcom/forja/trace/Shape;Ljava/lang/String;)V", 2);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Dispatch.byParent -> Shape.draw: argument 1, possible",
                        "> Dispatch.byParent -> Round.draw: argument 1, possible",
                        "> Round.draw -> Shape.draw: argument 1, possible",
                        "> Shape.draw -> Round.draw: return, possible",
                        "> Shape.draw -> Dispatch.byParent: return, possible",
                        "> Round.draw -> Dispatch.byParent: return, possible",
                        "> Dispatch.byParent -> Dispatch.sink: argument 1, possible");
    }

    @Test
    void anObjectMadeInTheFunctionHasOneClass() {
        TraceResult r = parameter("Dispatch", "byNew(Ljava/lang/String;)V", 1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Dispatch.byNew -> Round.draw: argument 1",
                        "> Round.draw -> Shape.draw: argument 1",
                        "> Shape.draw -> Round.draw: return");
    }

    // --- Functions outside the APK ---------------------------------------------------------------

    @Test
    void whatALibraryReturnsIsPossible() {
        // number() gets the length: it says something about the value, but is not it.
        TraceResult r = parameter("Outside", "text(Ljava/lang/String;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Outside.text, the start, noCallers 1",
                        "String.trim, library",
                        "String.length, library",
                        "Outside.sink");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Outside.text -> String.trim: argument 0",
                        "> String.trim -> Outside.text: return, possible",
                        "> Outside.text -> Outside.sink: argument 1, possible",
                        "> Outside.text -> String.length: argument 0");
    }

    @Test
    void aNumberInItsObjectIsTheSame() {
        TraceResult r = parameter("Outside", "boxed(I)V", 1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Outside.boxed -> Integer.valueOf: argument 1",
                        "> Integer.valueOf -> Outside.boxed: return",
                        "> Outside.boxed -> Outside.sink: argument 1");
    }

    @Test
    void whatALibraryHandsToACallbackIsPossible() {
        TraceResult r = parameter("Callback", "attach(Landroid/widget/Button;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Callback.attach, the start, noCallers 1",
                        "Button.setOnClickListener, library",
                        "Click.onClick",
                        "Click.sink");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Callback.attach -> Button.setOnClickListener: argument 0",
                        "> Button.setOnClickListener -> Click.onClick: argument 1, possible",
                        "> Click.onClick -> Click.sink: argument 1, possible");
    }

    @Test
    void aCallbackRunsOnItself() {
        TraceResult r =
                parameter("Callback", "listen(Landroid/view/View;Lcom/forja/trace/Click;)V", 2);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Callback.listen -> View.setOnClickListener: argument 1",
                        "> View.setOnClickListener -> Click.onClick: argument 0, possible");
    }

    @Test
    void aCallbackThatTakesNothingGetsNothing() {
        TraceResult r = parameter("Callback", "later(Landroid/os/Handler;J)V", 2);
        assertThat(edges(r))
                .containsExactlyInAnyOrder("> Callback.later -> Handler.postDelayed: argument 2");
    }

    @Test
    void javasOwnCallbacksAreFollowed() {
        TraceResult r =
                parameter(
                        "Listeners",
                        "each(Ljava/util/Optional;Landroid/content/SharedPreferences;)V",
                        1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Listeners.each -> Optional.ifPresent: argument 0",
                        "> Optional.ifPresent -> Listeners.accept: argument 1, possible");
        r =
                parameter(
                        "Listeners",
                        "each(Ljava/util/Optional;Landroid/content/SharedPreferences;)V",
                        2);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Listeners.each ->"
                                + " SharedPreferences.registerOnSharedPreferenceChangeListener:"
                                + " argument 0",
                        "> SharedPreferences.registerOnSharedPreferenceChangeListener ->"
                                + " Listeners.onSharedPreferenceChanged: argument 1, possible");
    }

    @Test
    void whatForgetsACallbackAndATextCallNothing() {
        String forget = "forget(Landroid/content/SharedPreferences;Landroid/text/Spannable;I)V";
        assertThat(edges(parameter("Listeners", forget, 1)))
                .containsExactly(
                        "> Listeners.forget ->"
                                + " SharedPreferences.unregisterOnSharedPreferenceChangeListener:"
                                + " argument 0");
        assertThat(edges(parameter("Listeners", forget, 3)))
                .containsExactly("> Listeners.forget -> Selection.setSelection: argument 2");
    }

    @Test
    void aCallbackAnswersWhatItInherits() {
        TraceResult r = parameter("Listeners", "give(Ljava/lang/String;)V", 1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Listeners.give -> Flow.give: argument 1",
                        "> Flow.give -> Ours.onNext: argument 1, possible");
    }

    @Test
    void manyThatTakeNothingAreNoCut() {
        // Click and Task1 to Task13: too many, but none is handed the delay.
        TraceResult r =
                parameter("Listeners", "wait(Landroid/os/Handler;Ljava/lang/Runnable;J)V", 3);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Listeners.wait, the start, noCallers 1", "Handler.postDelayed, library");
        // The Runnable itself may be any of them.
        r = parameter("Listeners", "wait(Landroid/os/Handler;Ljava/lang/Runnable;J)V", 2);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Listeners.wait, the start, noCallers 1",
                        "Handler.postDelayed, library, manyTargets 14");
    }

    @Test
    void aLambdaLinkedAtRunTimeIsNoOtherCallback() {
        TraceResult r = parameter("Listeners", "lambda(Landroid/widget/Button;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Listeners.lambda, the start, noCallers 1",
                        "Button.setOnClickListener, library, dynamic 1");
    }

    @Test
    void whatOnlyAndroidCallsSaysSo() {
        TraceResult r = parameter("Click", "onClick(Landroid/view/View;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Click.onClick, the start, outsideCaller 1", "Click.sink");
    }

    @Test
    void reflectionIsACutAndWhatItReturnsIsPossible() {
        TraceResult r =
                parameter("Unseen", "reflect(Ljava/lang/reflect/Method;Ljava/lang/String;)V", 2);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Unseen.reflect, the start, noCallers 1",
                        "Method.invoke, library, reflection 1",
                        "Unseen.sink");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Unseen.reflect -> Method.invoke: argument 2, possible",
                        "> Method.invoke -> Unseen.reflect: return, possible",
                        "> Unseen.reflect -> Unseen.sink: argument 1, possible");
    }

    @Test
    void nativeCodeIsACutAndWhatItReturnsIsPossible() {
        TraceResult r = parameter("Unseen", "sealed(Ljava/lang/String;)V", 1);
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Unseen.sealed, the start, noCallers 1",
                        "Unseen.seal, native 1",
                        "Unseen.sink");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Unseen.sealed -> Unseen.seal: argument 1",
                        "> Unseen.seal -> Unseen.sealed: return, possible",
                        "> Unseen.sealed -> Unseen.sink: argument 1, possible");
    }

    @Test
    void whatIsReadFromAnArrayIsPossible() {
        TraceResult r = parameter("Unseen", "array(Ljava/lang/String;Ljava/lang/String;I)V", 1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder("> Unseen.array -> Unseen.sink: argument 1, possible");
    }

    @Test
    void aListTakesWhatIsPutInItToWhoReadsIt() {
        TraceResult r = parameter("Outside", "keep(Ljava/lang/String;)V", 1);
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "> Outside.keep -> List.add: argument 1",
                        "> Outside.keep -> Outside.show: field list, possible",
                        "> Outside.show -> List.get: argument 0, possible",
                        "> List.get -> Outside.show: return, possible",
                        "> Outside.show -> Outside.sink: argument 1, possible");
    }

    @Test
    void whatIsReadFromAListComesFromWhoFilledIt() {
        // List is not in the APK: the code has its name, with no annotation.
        ClassCodeResult code = code("Outside");
        TraceResult r = start(code, code.code().indexOf("get(0)"));
        assertThat(nodes(r))
                .containsExactlyInAnyOrder(
                        "Outside.show, the start, neverWritten 1",
                        "List.get, library",
                        "Outside.keep, noCallers 1",
                        "List.add, library",
                        "Outside.sink");
        assertThat(edges(r))
                .containsExactlyInAnyOrder(
                        "< List.get -> Outside.show: return",
                        "< Outside.show -> List.get: argument 0, possible",
                        "< Outside.keep -> Outside.show: field list, possible",
                        "< Outside.keep -> List.add: argument 1, possible",
                        "> Outside.show -> Outside.sink: argument 1");
    }

    // --- From the graph to the code --------------------------------------------------------------

    /** The line the app lands on, with the name under the caret in brackets. */
    private static String line(TracePlaceResult p) {
        String text = p.place().text();
        return text.substring(0, p.place().from())
                + "["
                + text.substring(p.place().from(), p.place().to())
                + "]"
                + text.substring(p.place().to());
    }

    @Test
    void aFunctionOpensWhereTheValueComesIn() {
        TraceResult r = parameter("Direct", "start(Ljava/lang/String;Ljava/lang/String;)V", 2);
        List<String> lines =
                r.nodes().stream().map(n -> line(project.tracePlace(n.enter()))).toList();
        assertThat(lines)
                .containsExactlyInAnyOrder(
                        "public static void start(String str, String [str2]) {",
                        "[start](\"one\", \"two\");",
                        "public static String middle(String [str], int i) {",
                        "public static String end(String [str]) {",
                        "public static void last(String [str]) {");
    }

    @Test
    void anEdgeOpensWhereItHappens() {
        TraceResult r = parameter("Direct", "start(Ljava/lang/String;Ljava/lang/String;)V", 2);
        List<String> lines =
                r.edges().stream()
                        .map(e -> line(project.tracePlace(e.places().getFirst())))
                        .toList();
        assertThat(lines)
                .contains("[start](\"one\", \"two\");", "return [end](str);")
                .anyMatch(l -> l.contains("[middle](str2, 7)"));
        assertThat(r.edges()).allMatch(e -> e.places().size() == 1);
    }

    @Test
    void aPlaceOfNoMethodIsRefused() {
        assertThatThrownBy(() ->
                        project.tracePlace(
                                new forja.protocol.TracePoint(PKG + "Direct;->gone()V", 0)))
                .isInstanceOf(UnknownNodeException.class);
    }

    // --- Sessions --------------------------------------------------------------------------------

    private static CodeAnnotation second(ClassCodeResult code) {
        return declared(code, "start(Ljava/lang/String;Ljava/lang/String;)V", 2);
    }

    @Test
    void theGraphSaysWhereItWasCut() {
        ClassCodeResult code = code("Direct");
        TraceResult r = start(code, second(code), 2);
        assertThat(r.nodes()).hasSize(2);
        assertThat(r.nodes().stream().flatMap(n -> n.cuts().stream()))
                .isNotEmpty()
                .allMatch(c -> c.why().equals("limit"));
        // Every edge joins two functions of the graph.
        assertThat(r.edges()).allMatch(e -> e.from() < 2 && e.to() < 2);
    }

    private static TraceResult rest(TraceResult first) {
        TraceResult r = first;
        while (!r.done()) r = project.continueTrace(r.trace(), NEVER);
        return r;
    }

    private static boolean cut(TraceNode n) {
        return n.cuts().stream().anyMatch(c -> c.why().equals("limit"));
    }

    @Test
    void whatTheLimitLeftOutCanBeFollowed() {
        ClassCodeResult code = code("Direct");
        CodeAnnotation at = second(code);
        TraceResult whole = start(code, at, LIMIT);
        assertThat(whole.nodes()).hasSizeGreaterThan(4);
        // From any size, and one function more each time, the graph ends up the same.
        for (int limit = 1; limit < whole.nodes().size(); limit++) {
            TraceResult r =
                    rest(project.startTrace(code.classId(), at.nodeId(), at.start(), limit, NEVER));
            assertThat(r.limit()).isEqualTo(limit);
            int times = 0;
            while (r.nodes().stream().anyMatch(TraceContractTest::cut)) {
                assertThat(times++).isLessThan(LIMIT);
                r = rest(project.expandTrace(r.trace(), null, 1, LIMIT, NEVER));
            }
            project.closeTrace(r.trace());
            assertThat(nodes(r)).containsExactlyInAnyOrderElementsOf(nodes(whole));
            assertThat(edges(r)).containsExactlyInAnyOrderElementsOf(edges(whole));
        }
    }

    @Test
    void oneFunctionIsFollowedAndNoOther() {
        ClassCodeResult code = code("Direct");
        CodeAnnotation at = second(code);
        int seen = 0;
        for (int limit = 2; limit < 8; limit++) {
            TraceResult r =
                    rest(project.startTrace(code.classId(), at.nodeId(), at.start(), limit, NEVER));
            List<TraceNode> before = r.nodes();
            List<TraceNode> stopped = before.stream().filter(TraceContractTest::cut).toList();
            if (stopped.size() > 1) {
                seen++;
                TraceNode one = stopped.getLast();
                TraceResult more = rest(project.expandTrace(r.trace(), one.id(), 50, LIMIT, NEVER));
                // The first new one hangs from it, and the others are as they were.
                assertThat(more.nodes()).hasSizeGreaterThan(before.size());
                assertThat(more.nodes().subList(0, before.size()))
                        .filteredOn(n -> !n.id().equals(one.id()))
                        .isEqualTo(before.stream().filter(n -> n != one).toList());
                assertThat(cut(more.nodes().get(before.indexOf(one)))).isFalse();
                assertThat(more.edges())
                        .anyMatch(e ->
                                Math.min(e.from(), e.to()) == before.indexOf(one)
                                        && Math.max(e.from(), e.to()) == before.size());
                // Nothing left there: nothing changes.
                assertThat(project.expandTrace(r.trace(), one.id(), 50, LIMIT, NEVER))
                        .isEqualTo(more);
                // Never above the most it may have.
                int most = more.nodes().size() + 1;
                assertThat(rest(project.expandTrace(r.trace(), null, 50, most, NEVER)).nodes())
                        .hasSizeLessThanOrEqualTo(most);
            }
            project.closeTrace(r.trace());
            assertThatThrownBy(() -> project.expandTrace(r.trace(), null, 1, LIMIT, NEVER))
                    .isInstanceOf(UnknownTraceException.class);
        }
        assertThat(seen).isPositive();
    }

    /** The trace of a parameter, with room for {@code limit} functions. */
    private static TraceResult parameter(String cls, String method, int which, int limit) {
        ClassCodeResult code = code(cls);
        CodeAnnotation at = declared(code, method, which);
        return rest(project.startTrace(code.classId(), at.nodeId(), at.start(), limit, NEVER));
    }

    private static TraceNode named(TraceResult r, String name) {
        return r.nodes().stream().filter(n -> n.name().equals(name)).findFirst().orElseThrow();
    }

    @Test
    void whatOneBranchAddsIsLinkedToTheOthers() {
        TraceResult r = parameter("Shared", "start(Ljava/lang/String;)V", 1, 3);
        assertThat(nodes(r))
                .containsExactly(
                        "Shared.start, the start, noCallers 1",
                        "Shared.a, limit 1",
                        "Shared.b, limit 2");
        // b goes to x too, which is now here; not to y, that nobody asked for.
        TraceResult more =
                rest(project.expandTrace(r.trace(), named(r, "a").id(), 25, LIMIT, NEVER));
        assertThat(nodes(more))
                .containsExactly(
                        "Shared.start, the start, noCallers 1",
                        "Shared.a",
                        "Shared.b, limit 1",
                        "Shared.x");
        assertThat(edges(more)).anyMatch(e -> e.startsWith("> Shared.b -> Shared.x"));
        // With no room for any other, too.
        TraceResult full = parameter("Shared", "start(Ljava/lang/String;)V", 1, 3);
        full = rest(project.expandTrace(full.trace(), named(full, "a").id(), 25, 4, NEVER));
        assertThat(edges(full)).anyMatch(e -> e.startsWith("> Shared.b -> Shared.x"));
    }

    @Test
    void aLibraryFunctionKeepsNoCutOfWhatWasFollowed() {
        TraceResult r = parameter("Shared", "shown(Landroid/widget/Button;)V", 1, 2);
        assertThat(r.nodes()).hasSize(2).allMatch(TraceContractTest::cut);
        TraceResult more =
                rest(project.expandTrace(r.trace(), named(r, "shown").id(), 25, LIMIT, NEVER));
        assertThat(more.nodes()).extracting(TraceNode::name).contains("onClick", "after");
        assertThat(more.nodes()).noneMatch(TraceContractTest::cut);
    }

    @Test
    void theFunctionFollowedComesBeforeWhatWasStopped() {
        TraceResult r = parameter("Wide", "all(Ljava/lang/String;)V", 1, 3);
        String left = named(r, "left").id();
        // Stopped at once: what left leads to is still to be done.
        assertThatThrownBy(() ->
                        project.expandTrace(
                                r.trace(),
                                left,
                                25,
                                LIMIT,
                                () -> {
                                    throw new CancellationException();
                                }))
                .isInstanceOf(CancellationException.class);
        TraceResult more =
                rest(project.expandTrace(r.trace(), named(r, "right").id(), 25, LIMIT, NEVER));
        assertThat(more.nodes().subList(3, more.nodes().size()))
                .hasSize(25)
                .allMatch(n -> n.name().startsWith("r"));
    }

    @Test
    void aFunctionLeftOutCountsOnce() {
        ClassCodeResult code = code("Locals");
        // pair(i, i): two ways to one function.
        assertThat(nodes(start(code, declared(code, "twice(I)V", 1), 1)))
                .containsExactly("Locals.twice, the start, limit 1, noCallers 1");
    }

    @Test
    void oneOfTooManyImplementationsHasCallers() {
        TraceResult r = parameter("Command7", "run(Ljava/lang/String;)V", 1);
        assertThat(nodes(r)).containsExactly("Command7.run, the start, manyTargets 13");
    }

    @Test
    void aCancelledTraceGoesOnWhereItWas() {
        ClassCodeResult code = code("Direct");
        CodeAnnotation at = second(code);
        int[] steps = {0};
        Runnable third =
                () -> {
                    if (++steps[0] == 3) throw new CancellationException();
                };
        TraceResult started =
                project.startTrace(code.classId(), at.nodeId(), at.start(), LIMIT, NEVER);
        project.closeTrace(started.trace());
        assertThatThrownBy(() ->
                        project.startTrace(code.classId(), at.nodeId(), at.start(), LIMIT, third))
                .isInstanceOf(CancellationException.class);
        // The next one kept its number, and what it had found.
        TraceResult r = project.continueTrace(started.trace() + 1, NEVER);
        assertThat(edges(r)).containsExactlyInAnyOrderElementsOf(edges(started));
        project.closeTrace(r.trace());
    }

    // --- The pass over all the code, which finds who calls a function through a Consumer
    // ----------

    private static final int FILLING = 40;
    private static final String CONSUMER = "Ljava/util/function/Consumer;";
    private static final String SHARED = PKG + "Shared;->name:Ljava/lang/String;";
    private static final String TO_TASK = "< Pool.go -> Task.accept: argument 1, possible";

    /** A project of its own, so nothing of it is read yet; the bytecode of a function, broken. */
    private static JadxProject pool(Path dir, boolean broken) throws IOException, InputException {
        List<String> files = new ArrayList<>();
        Files.createDirectories(dir);
        BiConsumer<String, List<String>> add =
                (name, body) -> {
                    var lines = new ArrayList<String>();
                    lines.add(".class public " + PKG + name + ";");
                    lines.add(".super Ljava/lang/Object;");
                    lines.addAll(body);
                    try {
                        files.add(Files.write(dir.resolve(name + ".smali"), lines).toString());
                    } catch (IOException e) {
                        throw new UncheckedIOException(e);
                    }
                };
        add.accept(
                "Task",
                List.of(
                        ".implements " + CONSUMER,
                        ".method public accept(Ljava/lang/Object;)V",
                        "    .registers 2",
                        "    return-void",
                        ".end method"));
        for (int i = 0; i < FILLING; i++) {
            add.accept(
                    "Filling" + i,
                    List.of(
                            ".method public static show()Ljava/lang/String;",
                            "    .registers 1",
                            "    sget-object v0, " + SHARED,
                            "    return-object v0",
                            ".end method"));
        }
        add.accept("Shared", List.of(".field public static name:Ljava/lang/String;"));
        add.accept(
                "Broken",
                List.of(
                        ".method public static take(Ljava/lang/Object;)V",
                        "    .registers 2",
                        "    const v0, 0x0badf00d",
                        "    invoke-static {p0}, " + PKG + "Broken;->take(Ljava/lang/Object;)V",
                        "    return-void",
                        ".end method"));
        add.accept(
                "Pool",
                List.of(
                        ".method public static go(" + CONSUMER + "Ljava/lang/Object;)V",
                        "    .registers 2",
                        "    invoke-interface {p0, p1}, "
                                + CONSUMER
                                + "->accept(Ljava/lang/Object;)V",
                        "    invoke-static {p1}, " + PKG + "Broken;->take(Ljava/lang/Object;)V",
                        "    return-void",
                        ".end method"));
        Path dex = dir.resolve("classes.dex");
        var options = new SmaliOptions();
        options.outputDexFile = dex.toString();
        assertThat(Smali.assemble(options, files)).isTrue();
        if (broken) breakCallAfter(dex, 0x0badf00d);
        return JadxProject.open(List.of(dex), JadxProject.Options.defaults(), OpenListener.NONE);
    }

    /** The call that comes after {@code const v0, mark} names a method that is not in the dex. */
    private static void breakCallAfter(Path dex, int mark) throws IOException {
        ByteBuffer bytes = ByteBuffer.wrap(Files.readAllBytes(dex)).order(ByteOrder.LITTLE_ENDIAN);
        int at = 0;
        while (bytes.getShort(at) != 0x14 || bytes.getInt(at + 2) != mark) at += 2;
        bytes.putShort(at + 8, (short) 0xffff);
        var sum = new Adler32();
        sum.update(bytes.array(), 12, bytes.capacity() - 12);
        bytes.putInt(8, (int) sum.getValue());
        Files.write(dex, bytes.array());
    }

    /** Of the object that {@code Task.accept} gets. */
    private static TraceResult task(JadxProject in, Runnable check) {
        return start(in, "Task", "accept(Ljava/lang/Object;)V", 1, check);
    }

    /** Of the one that {@code Pool.go} gives it. */
    private static TraceResult go(JadxProject in, Runnable check) {
        return start(in, "Pool", "go(" + CONSUMER + "Ljava/lang/Object;)V", 2, check);
    }

    private static TraceResult start(
            JadxProject in, String cls, String method, int n, Runnable check) {
        ClassCodeResult code = in.classCode(PKG + cls + ";");
        CodeAnnotation at = declared(code, method, n);
        return in.startTrace(code.classId(), at.nodeId(), at.start(), LIMIT, check);
    }

    private static TraceResult whole(JadxProject in, TraceResult first) {
        TraceResult r = first;
        while (!r.done()) r = in.continueTrace(r.trace(), NEVER);
        return r;
    }

    @Test
    void theReadingOfAllTheCodeStopsAndGoesOn(@TempDir Path dir) throws Exception {
        int[] steps = {0};
        Runnable everyThird =
                () -> {
                    if (++steps[0] % 3 == 0) throw new CancellationException();
                };
        try (var in = pool(dir, false)) {
            // It takes the number after this one's, which does not need the reading.
            int id = go(in, NEVER).trace() + 1;
            assertThatThrownBy(() -> task(in, everyThird))
                    .isInstanceOf(CancellationException.class);
            TraceResult r = null;
            while (r == null || !r.done()) {
                try {
                    r = in.continueTrace(id, everyThird);
                } catch (CancellationException e) {
                    // Once more, from there.
                }
            }
            assertThat(edges(r)).containsExactly(TO_TASK);
        }
        // At each class, not only between functions.
        assertThat(steps[0]).isGreaterThan(FILLING);
    }

    /** #114: who uses a field may be thousands, more than there is time to read in one answer. */
    @Test
    void theReadingOfTheUsersOfAFieldStopsAndGoesOn(@TempDir Path dir) throws Exception {
        int[] steps = {0};
        Runnable everyThird =
                () -> {
                    if (++steps[0] % 3 == 0) throw new CancellationException();
                };
        try (var in = pool(dir, false)) {
            int id = go(in, NEVER).trace() + 1;
            ClassCodeResult code = in.classCode(PKG + "Shared;");
            int at = declaration(code, "name:Ljava/lang/String;");
            int start = code.annotations().get(at).start();
            assertThatThrownBy(
                            () -> in.startTrace(code.classId(), SHARED, start, LIMIT, everyThird))
                    .isInstanceOf(CancellationException.class);
            // Within the first step: nobody is known to read it yet.
            assertThat(steps[0]).isEqualTo(3);
            TraceResult r = null;
            int stops = 0;
            while (r == null || !r.done()) {
                try {
                    r = in.continueTrace(id, everyThird);
                } catch (CancellationException e) {
                    stops++;
                }
            }
            assertThat(r.nodes()).hasSize(FILLING + 1);
            // Two are read between stops, and no more.
            assertThat(stops).isGreaterThanOrEqualTo(FILLING / 2 - 1);
        }
    }

    @Test
    void brokenBytecodeIsACutAndTheRestIsRead(@TempDir Path dir) throws Exception {
        try (var in = pool(dir, true)) {
            // The second must not find it read by halves.
            assertThat(edges(whole(in, task(in, NEVER)))).containsExactly(TO_TASK);
            assertThat(edges(whole(in, task(in, NEVER)))).containsExactly(TO_TASK);
            assertThat(nodes(whole(in, go(in, NEVER))))
                    .containsExactlyInAnyOrder(
                            "Pool.go, the start, noCallers 1",
                            "Task.accept",
                            "Consumer.accept, library",
                            "Broken.take, unreadable 1");
        }
    }

    @Test
    void aTraceHasANumberOfItsOwnInAnyProject(@TempDir Path one, @TempDir Path other)
            throws Exception {
        try (var a = pool(one, false);
                var b = pool(other, false)) {
            assertThat(task(a, NEVER).trace()).isNotEqualTo(task(b, NEVER).trace());
        }
    }

    @Test
    void aClosedTraceIsGone() {
        ClassCodeResult code = code("Direct");
        CodeAnnotation at = second(code);
        TraceResult r = project.startTrace(code.classId(), at.nodeId(), at.start(), LIMIT, NEVER);
        project.closeTrace(r.trace());
        assertThatThrownBy(() -> project.continueTrace(r.trace(), NEVER))
                .isInstanceOf(UnknownTraceException.class);
    }

    @Test
    void whatIsNotAValueIsRefused() {
        String cls = PKG + "Direct;";
        for (String id : List.of(cls, "local:0", "local:x", cls + "->gone:I", "pkg:com.forja")) {
            assertThatThrownBy(() -> project.startTrace(cls, id, 0, LIMIT, NEVER))
                    .as(id)
                    .isInstanceOf(UnknownTraceException.class);
        }
    }
}
