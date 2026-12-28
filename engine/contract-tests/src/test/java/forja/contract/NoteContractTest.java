package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.NodeDescription;
import forja.protocol.NodeKind;
import forja.protocol.NoteAnchor;
import forja.protocol.NotePlace;
import forja.protocol.TreeNode;
import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * What a note on a line is tied to, and where the code shows it again (S3-05): exact answers on
 * {@code resources/notes}, and properties over every line of every class of the fixtures.
 */
class NoteContractTest {

    private static final String NOTES = "Lcom/forja/notes/Notes;";
    private static final String INNER = "Lcom/forja/notes/Notes$Inner;";
    private static final String RUN = NOTES + "->run(I)V";
    private static final String LOG = NOTES + "->log(Ljava/lang/String;)V";
    private static final String MAKE = NOTES + "->make()Ljava/lang/Runnable;";
    private static final String LAMBDA = NOTES + "->lambda$make$0()V";
    private static final Runnable NEVER = () -> {};
    private static JadxProject project;

    @BeforeAll
    static void open() throws IOException, URISyntaxException, InputException {
        var inputs = new ArrayList<>(Fixtures.smaliFiles());
        for (String dir : List.of("/notes", "/cfg", "/flow", "/trace")) {
            inputs.addAll(smaliIn(Path.of(NoteContractTest.class.getResource(dir).toURI())));
        }
        inputs.addAll(smaliIn(Path.of("src/fixture/smali")));
        project = JadxProject.open(inputs, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    private static List<Path> smaliIn(Path dir) throws IOException {
        try (Stream<Path> files = Files.walk(dir)) {
            return files.filter(p -> p.toString().endsWith(".smali")).sorted().toList();
        }
    }

    @AfterAll
    static void close() {
        project.close();
    }

    private static String code(String classId, String view) {
        return view.equals("java")
                ? project.classCode(classId).code()
                : project.classSmali(classId).code();
    }

    /** The anchor of the line that has {@code text}, the {@code nth} time it is written. */
    private static NoteAnchor on(String view, String text, int nth) {
        String code = code(NOTES, view);
        int at = -1;
        for (int i = 0; i <= nth; i++) {
            at = code.indexOf(text, at + 1);
            assertThat(at).as(text).isNotNegative();
        }
        return project.noteAnchor(NOTES, view, at, NEVER);
    }

    private static NoteAnchor on(String view, String text) {
        return on(view, text, 0);
    }

    /** The line, stripped, where the view shows an anchor; {@code ~} before one not exact. */
    private static String shows(String view, NoteAnchor anchor) {
        NotePlace place = project.notePlaces(NOTES, view, List.of(anchor), NEVER).getFirst();
        if (place == null) return null;
        String code = code(NOTES, view);
        int end = code.indexOf('\n', place.start());
        String line = code.substring(place.start(), end < 0 ? code.length() : end);
        assertThat(line).doesNotStartWith(" ");
        return (place.exact() ? "" : "~") + line;
    }

    private static NoteAnchor anchor(String node, Integer offset) {
        return new NoteAnchor(node, offset);
    }

    // --- Java ------------------------------------------------------------------------------------

    @Test
    void aStatementInJavaIsItsInstructionAndShowsInSmaliToo() {
        var first = on("java", "log(\"first\");");
        assertThat(first).isEqualTo(anchor(RUN, 2));
        assertThat(shows("java", first)).isEqualTo("log(\"first\");");
        assertThat(shows("smali", first))
                .startsWith("invoke-static {v0}, Lcom/forja/notes/Notes;->log");
        assertThat(on("java", "if (i > 0) {")).isEqualTo(anchor(RUN, 5));
    }

    @Test
    void aLineWithNoStatementTakesTheOneAbove() {
        var last = on("java", "log(\"second\");");
        assertThat(last).isEqualTo(anchor(RUN, 9));
        // The closing braces of the if and of the method.
        assertThat(on("java", "        }\n    }\n}")).isEqualTo(last);
        assertThat(on("java", "    }\n}")).isEqualTo(last);
        assertThat(shows("java", last)).isEqualTo("log(\"second\");");
    }

    @Test
    void declarationsAreTheirSymbolsWithWhatIsAboveThem() {
        assertThat(on("java", "public static final String NAME"))
                .isEqualTo(anchor(NOTES + "->NAME:Ljava/lang/String;", null));
        assertThat(on("java", "public int count;")).isEqualTo(anchor(NOTES + "->count:I", null));
        assertThat(on("java", "public void run(int i)")).isEqualTo(anchor(RUN, null));
        assertThat(on("java", "public class Notes")).isEqualTo(anchor(NOTES, null));
        assertThat(on("java", "public class Inner")).isEqualTo(anchor(INNER, null));
        // jadx's comment over the inner class, the package line and a blank one.
        assertThat(on("java", "loaded from", 1)).isEqualTo(anchor(INNER, null));
        assertThat(on("java", "package ")).isEqualTo(anchor(NOTES, null));
        int blank = code(NOTES, "java").indexOf("\n\n    public static void log") + 1;
        assertThat(project.noteAnchor(NOTES, "java", blank, NEVER)).isEqualTo(anchor(NOTES, null));
        assertThat(shows("java", anchor(RUN, null)))
                .isEqualTo("public void run(int i) throws Exception {");
        assertThat(shows("smali", anchor(RUN, null))).isEqualTo(".method public run(I)V");
        assertThat(shows("smali", anchor(NOTES + "->count:I", null)))
                .isEqualTo(".field public count:I");
    }

    @Test
    void anEnumValueIsItsField() {
        String level = "Lcom/forja/fixtures/Config$Level;";
        String config = "Lcom/forja/fixtures/Config;";
        String code = project.classCode(config).code();
        var found = project.noteAnchor(config, "java", code.indexOf("LOW(1),"), NEVER);
        assertThat(found).isEqualTo(anchor(level + "->LOW:" + level, null));
        var place = project.notePlaces(config, "java", List.of(found), NEVER).getFirst();
        assertThat(place).isEqualTo(new NotePlace(code.indexOf("LOW(1),"), true));
    }

    @Test
    void aLambdaWrittenInlineBelongsToWhereItIsMade() {
        var inline = on("java", "log(\"inside\");");
        assertThat(inline.node()).isEqualTo(MAKE);
        assertThat(inline).isEqualTo(on("java", "return () -> {"));
        // And what is written in the lambda's own method has no line of its own in Java.
        var own = on("smali", "const-string v0, \"inside\"");
        assertThat(own).isEqualTo(anchor(LAMBDA, 0));
        assertThat(shows("java", own)).isEqualTo("~public class Notes implements Comparable {");
        assertThat(shows("java", anchor(LAMBDA, null)))
                .isEqualTo("~public class Notes implements Comparable {");
    }

    @Test
    void aBridgeIsNotWrittenInJava() {
        var bridge = on("smali", "check-cast p1");
        assertThat(bridge.node()).isEqualTo(NOTES + "->compareTo(Ljava/lang/Object;)I");
        assertThat(shows("java", bridge)).isEqualTo("~public class Notes implements Comparable {");
    }

    @Test
    void anInstructionJavaDoesNotWriteShowsOnItsStatement() {
        // jadx marks a statement with its last instruction: the const-string is of the call's.
        var constant = on("smali", "const-string v0, \"second\"");
        assertThat(constant).isEqualTo(anchor(RUN, 7));
        assertThat(shows("java", constant)).isEqualTo("~log(\"second\");");
        var first = on("smali", "const-string v0, \"first\"");
        assertThat(first).isEqualTo(anchor(RUN, 0));
        assertThat(shows("java", first)).isEqualTo("~log(\"first\");");
        // After every statement, the return that Java leaves out: the last one.
        assertThat(shows("java", anchor(RUN, 12))).isEqualTo("~log(\"second\");");
        // The other way round, smali writes every instruction.
        assertThat(shows("smali", constant)).isEqualTo("const-string v0, \"second\"");
    }

    // --- Smali -----------------------------------------------------------------------------------

    @Test
    void directivesAndLabelsTakeTheNextInstruction() {
        var first = anchor(RUN, 0);
        assertThat(on("smali", ".line 10")).isEqualTo(first);
        assertThat(on("smali", ".annotation system Ldalvik/annotation/Throws;")).isEqualTo(first);
        assertThat(on("smali", "Ljava/lang/Exception;")).isEqualTo(first);
        String code = code(NOTES, "smali");
        int label = code.indexOf("    :cond", code.indexOf(".method public run(I)V"));
        assertThat(project.noteAnchor(NOTES, "smali", label, NEVER)).isEqualTo(anchor(RUN, 12));
        // Past the last instruction: the last one.
        int end = code.indexOf(".end method", label);
        assertThat(project.noteAnchor(NOTES, "smali", end, NEVER)).isEqualTo(anchor(RUN, 12));
    }

    @Test
    void theRestOfTheSmaliIsTheClassAroundIt() {
        assertThat(on("smali", ".super")).isEqualTo(anchor(NOTES, null));
        assertThat(on("smali", "# direct methods")).isEqualTo(anchor(NOTES, null));
        assertThat(on("smali", ".field public count:I"))
                .isEqualTo(anchor(NOTES + "->count:I", null));
        assertThat(on("smali", ".field private total:J"))
                .isEqualTo(anchor(INNER + "->total:J", null));
        assertThat(on("smali", "# instance fields", 1)).isEqualTo(anchor(INNER, null));
    }

    // --- What cannot be --------------------------------------------------------------------------

    @Test
    void whatIsNotOfTheClassHasNoPlace() {
        for (String view : List.of("java", "smali")) {
            var places =
                    project.notePlaces(
                            NOTES,
                            view,
                            List.of(
                                    anchor("Lcom/forja/fixtures/Calc;", null),
                                    anchor(NOTES + "->gone()V", 0),
                                    anchor(NOTES + "->gone:I", null),
                                    anchor(NOTES, 4),
                                    anchor(NOTES + "->count:I", 4),
                                    anchor("nonsense", null),
                                    anchor(RUN, null)),
                            NEVER);
            assertThat(places.subList(0, 6)).containsOnlyNulls();
            assertThat(places.get(6)).isNotNull();
        }
        assertThatThrownBy(() -> project.noteAnchor("Lnot/There;", "java", 0, NEVER))
                .isInstanceOf(UnknownNodeException.class);
    }

    @Test
    void aCancelledRequestStops() {
        Runnable stop =
                () -> {
                    throw new CancellationException();
                };
        assertThatThrownBy(() -> project.noteAnchor(NOTES, "java", 0, stop))
                .isInstanceOf(CancellationException.class);
        assertThatThrownBy(() -> project.notePlaces(NOTES, "smali", List.of(anchor(RUN, 0)), stop))
                .isInstanceOf(CancellationException.class);
        assertThatThrownBy(() -> project.describe(List.of(NOTES), stop))
                .isInstanceOf(CancellationException.class);
    }

    // --- Names -----------------------------------------------------------------------------------

    @Test
    void describesClassesAndMembers() {
        var found =
                project.describe(
                        java.util.Arrays.asList(
                                NOTES,
                                RUN,
                                INNER + "->total:J",
                                INNER + "-><init>()V",
                                NOTES + "->NAME:Ljava/lang/String;",
                                "Lcom/forja/fixtures/Outer$1;->run()V",
                                NOTES + "->gone()V",
                                "Ljava/lang/String;",
                                "res:x"),
                        NEVER);
        assertThat(found.get(0))
                .extracting(
                        NodeDescription::kind,
                        NodeDescription::name,
                        NodeDescription::owner,
                        NodeDescription::classId,
                        NodeDescription::pkg,
                        NodeDescription::params,
                        NodeDescription::order)
                .containsExactly(
                        NodeKind.CLASS, "Notes", "Notes", NOTES, "com.forja.notes", null, 0);
        assertThat(found.get(1))
                .extracting(NodeDescription::kind, NodeDescription::name, NodeDescription::params)
                .containsExactly("method", "run", "(int)");
        assertThat(found.get(2))
                .extracting(
                        NodeDescription::kind,
                        NodeDescription::owner,
                        NodeDescription::top,
                        NodeDescription::classId)
                .containsExactly(NodeKind.FIELD, "Notes.Inner", "Notes", NOTES);
        assertThat(found.get(3))
                .extracting(NodeDescription::kind, NodeDescription::name)
                .containsExactly("constructor", "Inner");
        assertThat(found.get(4).kind()).isEqualTo(NodeKind.CONSTANT);
        // A class jadx leaves out of the tree is held by the one that makes it.
        assertThat(found.get(5).classId()).isEqualTo("Lcom/forja/fixtures/Outer;");
        assertThat(found.subList(6, 9)).containsOnlyNulls();
        // In the order they are declared, the inner classes after the top one.
        assertThat(found.get(1).order()).isGreaterThan(found.get(4).order());
        assertThat(found.get(2).order()).isGreaterThan(found.get(1).order());
    }

    private static String signature(String id) {
        return project.describe(List.of(id), NEVER).getFirst().signature();
    }

    @Test
    void theSignatureSaysTheDeclarationOnOneLine() {
        assertThat(signature(NOTES)).isEqualTo("public class Notes implements Comparable");
        assertThat(signature(INNER)).isEqualTo("public class Notes.Inner");
        assertThat(signature("Lcom/forja/cfg/Abstract;"))
                .isEqualTo("public abstract class Abstract");
        assertThat(signature("Lcom/forja/trace/Port;")).isEqualTo("public interface Port");
        String level = "Lcom/forja/fixtures/Config$Level;";
        assertThat(signature(level))
                .doesNotContain("final", "extends")
                .endsWith("enum Config.Level");

        assertThat(signature(RUN)).isEqualTo("public void Notes.run(int)");
        assertThat(signature(LOG)).isEqualTo("public static void Notes.log(String)");
        assertThat(signature("Lcom/forja/trace/Port;->send(Ljava/lang/String;)V"))
                .isEqualTo("public abstract void Port.send(String)");
        assertThat(signature(INNER + "-><init>()V")).isEqualTo("public Notes.Inner()");
        assertThat(signature(level + "-><clinit>()V")).isEqualTo("static {}");
        assertThat(signature("Lcom/forja/cfg/Flow;->data(I)[I"))
                .isEqualTo("public static int[] Flow.data(int)");

        assertThat(signature(INNER + "->total:J")).isEqualTo("private long Notes.Inner.total");
        assertThat(signature(NOTES + "->NAME:Ljava/lang/String;"))
                .isEqualTo("public static final String Notes.NAME");
        assertThat(signature(level + "->$VALUES:[" + level))
                .isEqualTo("private static final Config.Level[] Config.Level.$VALUES");
    }

    @Test
    void typesNestedWithoutEndDoNotLeaveTheOthersWithoutTheirNames(@TempDir Path tmp)
            throws Exception {
        int depth = 300; // with thousands jadx gives up and leaves the plain type
        String type = "Ljava/util/List<".repeat(depth) + "Ljava/lang/String;" + ">;".repeat(depth);
        Path deep =
                Files.writeString(
                        tmp.resolve("Deep.smali"),
                        """
                        .class public abstract enum La/Deep;
                        .super Ljava/lang/Enum;
                        .field public list:Ljava/util/List;
                            .annotation system Ldalvik/annotation/Signature;
                                value = { "%s" }
                            .end annotation
                        .end field
                        .field public plain:I
                        """
                                .formatted(type));
        try (var opened =
                JadxProject.open(
                        List.of(deep), JadxProject.Options.defaults(), OpenListener.NONE)) {
            var found =
                    opened.describe(
                            List.of(
                                    "La/Deep;->list:Ljava/util/List;",
                                    "La/Deep;->plain:I",
                                    "La/Deep;"),
                            NEVER);
            System.err.println(
                    "DEEP "
                            + found.get(0).signature().length()
                            + " "
                            + found.get(0)
                                    .signature()
                                    .substring(0, Math.min(120, found.get(0).signature().length()))
                            + " | "
                            + found.get(2).signature());
            assertThat(found.get(0).signature()).startsWith("public List").endsWith(" Deep.list");
            assertThat(found.get(0).signature().length()).isLessThan(100);
            assertThat(found.get(1).signature()).isEqualTo("public int Deep.plain");
            assertThat(found.get(2).signature()).doesNotContain("abstract");
        }
    }

    // --- Every line ------------------------------------------------------------------------------

    private static List<String> topClasses() {
        var out = new ArrayList<String>();
        var todo = new ArrayList<>(project.roots());
        while (!todo.isEmpty()) {
            TreeNode node = todo.removeLast();
            if (node.id().startsWith("pkg:")) todo.addAll(project.children(node.id()));
            else if (node.id().startsWith("L")) out.add(node.id());
        }
        return out;
    }

    private static int lineOf(String code, int position) {
        return (int) code.substring(0, position).chars().filter(c -> c == '\n').count();
    }

    /** Java declares it in the middle of the statement that makes it: that line is the method's. */
    private static boolean anonymousClass(NoteAnchor anchor) {
        return anchor.node().matches("[^>]*\\$[A-Za-z]*\\d+;");
    }

    @Test
    void everyLineOfEveryClassComesBackToItsPlace() {
        List<String> classes = topClasses();
        assertThat(classes).hasSizeGreaterThan(30);
        var wrong = new ArrayList<String>();
        for (String classId : classes) {
            for (String view : List.of("java", "smali")) {
                String code = code(classId, view);
                String other = view.equals("java") ? "smali" : "java";
                String[] lines = code.split("\n", -1);
                var anchors = new ArrayList<NoteAnchor>();
                int at = 0;
                for (String line : lines) {
                    anchors.add(project.noteAnchor(classId, view, at, NEVER));
                    at += line.length() + 1;
                }
                var places = project.notePlaces(classId, view, anchors, NEVER);
                var there = project.notePlaces(classId, other, anchors, NEVER);
                Map<Integer, NoteAnchor> taken = new HashMap<>();
                for (int i = 0; i < lines.length; i++) {
                    String where = classId + " " + view + " line " + (i + 1) + ": " + lines[i];
                    NotePlace place = places.get(i);
                    if (place == null || !place.exact()) {
                        wrong.add(where + " has no exact place: " + place);
                        continue;
                    }
                    int line = lineOf(code, place.start());
                    // Below only over a declaration, or, in smali, over lines that take the same
                    // instruction: directives and labels before it.
                    for (int j = i; j < line; j++) {
                        boolean header =
                                view.equals("java")
                                        ? anchors.get(i).offset() == null
                                        : anchors.get(j).equals(anchors.get(i));
                        if (!header) wrong.add(where + " goes down past: " + lines[j]);
                    }
                    var back = project.noteAnchor(classId, view, place.start(), NEVER);
                    if (!back.equals(anchors.get(i))) wrong.add(where + " comes back as " + back);
                    var one = taken.put(line, anchors.get(i));
                    if (one != null && !one.equals(anchors.get(i))) {
                        wrong.add(where + " falls with " + one);
                    }
                    // Seen from the other view it is in the same member.
                    NotePlace seen = there.get(i);
                    if (seen == null) {
                        wrong.add(where + " is nowhere in " + other);
                    } else if (seen.exact() && !anonymousClass(anchors.get(i))) {
                        var then = project.noteAnchor(classId, other, seen.start(), NEVER);
                        if (!then.node().equals(anchors.get(i).node())) {
                            wrong.add(where + " is in " + other + " " + then);
                        }
                    }
                }
            }
        }
        assertThat(wrong).isEmpty();
    }
}
