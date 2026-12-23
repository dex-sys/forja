package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.adapter.UnknownTraceException;
import forja.protocol.ClassCodeResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.NodeKind;
import forja.protocol.TraceEdge;
import forja.protocol.TraceNode;
import forja.protocol.TracePlaceResult;
import forja.protocol.TraceResult;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * The trace of a value (S3-16): the graph of each fixture of {@code resources/trace}, whole. The
 * expected ones come from reading the smali: a node or an edge too many is as wrong as one missing.
 */
class TraceContractTest {

    private static final String PKG = "Lcom/forja/trace/";
    private static final Runnable NEVER = () -> {};
    private static final int LIMIT = 100;
    private static JadxProject project;

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        Path dir = Path.of(TraceContractTest.class.getResource("/trace").toURI());
        try (var files = Files.list(dir)) {
            List<Path> smali = files.sorted().toList();
            project = JadxProject.open(smali, JadxProject.Options.defaults(), OpenListener.NONE);
        }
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
        int left = n;
        for (int i = declaration(code, method) + 1; ; i++) {
            CodeAnnotation a = code.annotations().get(i);
            if (a.declaration() && a.kind().equals(NodeKind.LOCAL) && --left == 0) {
                return start(code, a, LIMIT);
            }
        }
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
        int i = declaration(code, "start(Ljava/lang/String;Ljava/lang/String;)V");
        return code.annotations().stream()
                .skip(i)
                .filter(a -> a.declaration() && a.kind().equals(NodeKind.LOCAL))
                .toList()
                .get(1);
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
