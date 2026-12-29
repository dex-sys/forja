package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import com.android.tools.smali.smali.Smali;
import com.android.tools.smali.smali.SmaliOptions;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.ClassCodeResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.NodeKind;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** {@code class/smali} (S2-09): the smali of a class, with what it names as annotations. */
class ClassSmaliContractTest {

    private static final String PKG = "Lcom/forja/fixtures/";
    private static final String DOG = PKG + "Dog;";
    private static final String ANIMAL = PKG + "Animal;";
    private static JadxProject project;

    @BeforeAll
    static void open() {
        project = Fixtures.open();
    }

    @AfterAll
    static void close() {
        project.close();
    }

    static Stream<String> allClasses() {
        return ClassCodeContractTest.allClasses();
    }

    @Test
    void aClassDeclaresItselfAndItsMembersWhereSmaliDoes() {
        var r = project.classSmali(DOG);
        assertThat(r.classId()).isEqualTo(DOG);
        assertThat(r.code()).contains(".class public " + DOG, ".method public greet()");
        assertThat(r.annotations())
                .filteredOn(CodeAnnotation::declaration)
                .extracting(CodeAnnotation::kind, CodeAnnotation::nodeId, a -> text(r, a))
                .containsExactly(
                        tuple(NodeKind.CLASS, DOG, DOG),
                        tuple(NodeKind.METHOD, DOG + "-><init>(Ljava/lang/String;)V", "<init>"),
                        tuple(NodeKind.METHOD, DOG + "->greet()Ljava/lang/String;", "greet"),
                        tuple(NodeKind.METHOD, DOG + "->sound()Ljava/lang/String;", "sound"));
    }

    @Test
    void aMemberNamedThroughASubclassLeadsToWhereItIsDeclared() {
        var r = project.classSmali(DOG);
        assertThat(r.annotations())
                .filteredOn(a -> !a.declaration() && !a.kind().equals(NodeKind.CLASS))
                .extracting(CodeAnnotation::kind, CodeAnnotation::nodeId, a -> text(r, a))
                .containsExactly(
                        tuple(NodeKind.METHOD, ANIMAL + "-><init>(Ljava/lang/String;)V", "<init>"),
                        tuple(
                                NodeKind.METHOD,
                                ANIMAL + "->describe()Ljava/lang/String;",
                                "describe"),
                        tuple(NodeKind.FIELD, ANIMAL + "->name:Ljava/lang/String;", "name"));
    }

    @Test
    void classesOfTheProjectAreNamedWholeAndTheRestAndStringsAreNot() {
        var r = project.classSmali(DOG);
        // .super, the constructor call, and the two members named through Dog. The class in the
        // string and java.lang.String are not annotated.
        assertThat(r.annotations())
                .filteredOn(a -> !a.declaration() && a.kind().equals(NodeKind.CLASS))
                .extracting(CodeAnnotation::nodeId, a -> text(r, a))
                .containsExactly(
                        tuple(ANIMAL, ANIMAL),
                        tuple(ANIMAL, ANIMAL),
                        tuple(DOG, DOG),
                        tuple(DOG, DOG));
        assertThat(r.code()).contains("\"" + ANIMAL + "->sound()Ljava/lang/String;\"");
    }

    @Test
    void anInnerClassIsAnsweredWithItsTopLevelClassWhoseSmaliHoldsIt() {
        var r = project.classSmali(PKG + "Outer$Inner;");
        assertThat(r.classId()).isEqualTo(PKG + "Outer;");
        assertThat(r.annotations())
                .filteredOn(a -> a.declaration() && a.kind().equals(NodeKind.CLASS))
                .extracting(CodeAnnotation::nodeId)
                .contains(PKG + "Outer;", PKG + "Outer$Inner;");
        // Each member is declared with its own class: `twice(I)I` is in both.
        assertThat(r.annotations())
                .filteredOn(a -> a.declaration() && a.kind().equals(NodeKind.METHOD))
                .extracting(CodeAnnotation::nodeId)
                .contains(PKG + "Outer;->twice(I)I", PKG + "Outer$Inner;->twice(I)I");
    }

    @Test
    void fieldsAreDeclaredWithTheirKind() {
        var r = project.classSmali(PKG + "Config;");
        assertThat(r.annotations())
                .filteredOn(a -> a.declaration() && !a.kind().equals(NodeKind.CLASS))
                .filteredOn(a -> a.nodeId().contains(":"))
                .extracting(CodeAnnotation::kind)
                .contains(NodeKind.CONSTANT, NodeKind.FIELD);
    }

    /** Whatever the class: each annotation covers the name it stands for, and they are sorted. */
    @ParameterizedTest
    @MethodSource("allClasses")
    void everyAnnotationCoversItsName(String classId) {
        var r = project.classSmali(classId);
        int last = -1;
        for (CodeAnnotation a : r.annotations()) {
            assertThat(a.start()).isGreaterThanOrEqualTo(last);
            last = a.start();
            String id = a.nodeId();
            int arrow = id.indexOf("->");
            String expected;
            if (a.kind().equals(NodeKind.CLASS)) {
                // A class is named by its id; a member through a subclass keeps the subclass.
                assertThat(text(r, a)).startsWith("L").endsWith(";");
                continue;
            } else if (a.kind().equals(NodeKind.METHOD)) {
                expected = id.substring(arrow + 2, id.indexOf('(', arrow));
            } else {
                expected = id.substring(arrow + 2, id.indexOf(':', arrow));
            }
            assertThat(text(r, a)).as("%s in %s", id, classId).isEqualTo(expected);
        }
    }

    /** Dex 040 allows them, and smali writes them between backticks. */
    @Test
    void namesWithSpacesAreFound(@TempDir Path dir) throws Exception {
        String odd = "Lcom/forja\u00a0x/A\u2003B;";
        String quoted = "Lcom/`forja\u00a0x`/`A\u2003B`;";
        Path smali =
                Files.writeString(
                        dir.resolve("Odd.smali"),
                        String.join(
                                "\n",
                                ".class public " + quoted,
                                ".super Ljava/lang/Object;",
                                ".field public static `a field`:" + quoted,
                                ".method public static `not run`([" + quoted + "I)V",
                                "    .registers 3",
                                "    sget-object v0, " + quoted + "->`a field`:" + quoted,
                                "    invoke-static {p0, p1}, "
                                        + quoted
                                        + "->`not run`(["
                                        + quoted
                                        + "I)V",
                                "    return-void",
                                ".end method",
                                ""));
        Path dex = dir.resolve("classes.dex");
        var options = new SmaliOptions();
        options.apiLevel = 30;
        options.outputDexFile = dex.toString();
        assertThat(Smali.assemble(options, List.of(smali.toString()))).isTrue();
        try (var p =
                JadxProject.open(List.of(dex), JadxProject.Options.defaults(), OpenListener.NONE)) {
            var r = p.classSmali(odd);
            String run = odd + "->not run([" + odd + "I)V";
            String field = odd + "->a field:" + odd;
            assertThat(r.annotations())
                    .extracting(CodeAnnotation::nodeId, a -> text(r, a), a -> a.declaration())
                    .containsExactly(
                            tuple(odd, quoted, true),
                            tuple(field, "a field", true),
                            tuple(odd, quoted, false),
                            tuple(run, "not run", true),
                            tuple(odd, quoted, false),
                            tuple(odd, quoted, false),
                            tuple(field, "a field", false),
                            tuple(odd, quoted, false),
                            tuple(odd, quoted, false),
                            tuple(run, "not run", false),
                            tuple(odd, quoted, false));
        }
    }

    @Test
    void anUnknownClassIsRejected() {
        assertThatThrownBy(() -> project.classSmali("Lcom/forja/Nope;"))
                .isInstanceOf(UnknownNodeException.class);
    }

    private static String text(ClassCodeResult r, CodeAnnotation a) {
        return r.code().substring(a.start(), a.end());
    }
}
