package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeKind;
import forja.protocol.TraceResult;
import forja.protocol.TreeNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * How long a trace takes to answer. Not a test: {@code ./gradlew :jadx-adapter:traceBench
 * -Papk=<file>} (docs/rendimiento.md).
 *
 * <p>In classes spread over the APK it traces a field and a parameter of each, to the end, as the
 * app does: each answer should take about 250 ms at most. The first one also prepares what the
 * traces of a project share. The class is decompiled before: the app has it on screen.
 */
public final class TraceBench {

    private static final int CLASSES = 150;
    private static final int LIMIT = 100;

    /** An answer of a trace: how long it took. */
    private record Answer(long nanos, String of, int nth) {}

    private TraceBench() {}

    public static void main(String[] args) throws Exception {
        if (args.length != 1 || !Files.isRegularFile(Path.of(args[0]))) {
            throw new IllegalArgumentException("Usage: TraceBench <apk>");
        }
        var apk = Path.of(args[0]);
        try (var project =
                JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE)) {
            List<String> classes = classes(project);
            var answers = new ArrayList<Answer>();
            int traces = 0;
            int step = Math.max(1, classes.size() / CLASSES);
            for (int i = step / 2; i < classes.size(); i += step) {
                var code = project.classCode(classes.get(i));
                for (CodeAnnotation at : values(code.annotations())) {
                    if (trace(project, code.classId(), at, answers)) traces++;
                }
            }
            if (answers.isEmpty()) throw new IllegalStateException("Nothing to trace");
            out("TraceBench " + apk.getFileName() + ", " + classes.size() + " classes");
            out(traces + " traces, " + answers.size() + " answers");
            out("the first: " + ms(answers.getFirst().nanos));
            var rest = new ArrayList<>(answers.subList(1, answers.size()));
            rest.sort((a, b) -> Long.compare(b.nanos, a.nanos));
            if (rest.isEmpty()) return;
            out("the rest: median " + ms(rest.get(rest.size() / 2).nanos));
            out("          p90    " + ms(rest.get(rest.size() / 10).nanos));
            for (Answer a : rest.subList(0, Math.min(5, rest.size()))) {
                out("slowest:  " + ms(a.nanos) + ", answer " + a.nth + " of " + a.of);
            }
        }
    }

    private static boolean trace(
            JadxProject project, String classId, CodeAnnotation at, List<Answer> answers) {
        String of = classId + " " + at.nodeId();
        long start = System.nanoTime();
        TraceResult result;
        try {
            result = project.startTrace(classId, at.nodeId(), at.start(), LIMIT, () -> {});
        } catch (UnknownTraceException e) {
            return false; // jadx left nothing of it in the bytecode
        }
        answers.add(new Answer(System.nanoTime() - start, of, 1));
        for (int n = 2; !result.done(); n++) {
            start = System.nanoTime();
            result = project.continueTrace(result.trace(), () -> {});
            answers.add(new Answer(System.nanoTime() - start, of, n));
        }
        project.closeTrace(result.trace());
        return true;
    }

    /** The first field and the first variable a class declares. */
    private static List<CodeAnnotation> values(List<CodeAnnotation> all) {
        var out = new ArrayList<CodeAnnotation>();
        for (String kind : List.of(NodeKind.FIELD, NodeKind.LOCAL)) {
            all.stream()
                    .filter(a -> a.declaration() && a.kind().equals(kind))
                    .findFirst()
                    .ifPresent(out::add);
        }
        return out;
    }

    private static List<String> classes(JadxProject project) {
        var out = new ArrayList<String>();
        var todo = new ArrayDeque<>(project.roots());
        while (!todo.isEmpty()) {
            TreeNode node = todo.poll();
            if (node.kind().equals(NodeKind.CLASS)) out.add(node.id());
            else if (node.kind().equals(NodeKind.PACKAGE)) todo.addAll(project.children(node.id()));
        }
        return out;
    }

    private static String ms(long nanos) {
        return String.format(Locale.ROOT, "%.1f ms", nanos / 1e6);
    }

    @SuppressWarnings("SystemOut") // The report of a command.
    private static void out(String line) {
        System.out.println(line);
    }
}
