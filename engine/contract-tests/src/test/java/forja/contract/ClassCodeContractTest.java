package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.ClassCodeResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.function.Predicate;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** {@code class/code}: decompiled Java plus its annotations. */
class ClassCodeContractTest {

    private static final String PKG = "Lcom/forja/fixtures/";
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
        return Stream.of(
                        "Animal",
                        "Dog",
                        "Calc",
                        "Config",
                        "Config$Level",
                        "Holder",
                        "Lambdas",
                        "Outer",
                        "Outer$Inner",
                        "Outer$1")
                .map(n -> PKG + n + ";");
    }

    @Test
    void inheritance() {
        var r = project.classCode(PKG + "Dog;");
        assertThat(r.code()).contains("public class Dog extends Animal {");
        assertThat(one(r, a -> a.declaration() && a.kind().equals(NodeKind.CLASS)))
                .extracting(CodeAnnotation::nodeId)
                .isEqualTo(PKG + "Dog;");
        assertThat(text(r, one(r, a -> a.nodeId().equals(PKG + "Animal;")))).isEqualTo("Animal");
        // The call to the parent constructor points to it, on the `super` keyword.
        var sup = one(r, a -> a.nodeId().equals(PKG + "Animal;-><init>(Ljava/lang/String;)V"));
        assertThat(text(r, sup)).isEqualTo("super");
    }

    @Test
    void eachOverloadHasItsOwnId() {
        var r = project.classCode(PKG + "Calc;");
        assertThat(r.annotations())
                .filteredOn(a -> a.declaration() && a.kind().equals(NodeKind.METHOD))
                .extracting(CodeAnnotation::nodeId)
                .contains(
                        PKG + "Calc;->add(II)I",
                        PKG + "Calc;->add(DD)D",
                        PKG + "Calc;->add(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;");
        // sum() calls two different overloads.
        assertThat(r.annotations())
                .filteredOn(a -> !a.declaration() && a.kind().equals(NodeKind.METHOD))
                .extracting(CodeAnnotation::nodeId)
                .containsExactlyInAnyOrder(
                        PKG + "Calc;->add(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                        PKG + "Calc;->add(II)I");
    }

    @Test
    void innerAndAnonymousClassesAreServedWithinTheirTopLevelClass() {
        var inner = project.classCode(PKG + "Outer$Inner;");
        assertThat(inner.classId()).isEqualTo(PKG + "Outer;");
        assertThat(text(inner, decl(inner, PKG + "Outer$Inner;"))).isEqualTo("Inner");

        var anonymous = project.classCode(PKG + "Outer$1;");
        assertThat(anonymous.classId()).isEqualTo(PKG + "Outer;");
        assertThat(anonymous.code()).contains("return new Runnable() {");
        // jadx declares an anonymous class on its `new` keyword.
        assertThat(text(anonymous, decl(anonymous, PKG + "Outer$1;"))).isEqualTo("new");
    }

    /** jadx declares it on the {@code package} keyword, which is not its name (#201). */
    @Test
    void aPackageInfoIsNotCalledPackage(@TempDir Path dir) throws Exception {
        Path smali =
                Files.writeString(
                        dir.resolve("package-info.smali"),
                        """
                        .class interface abstract synthetic Lcom/a/package-info;
                        .super Ljava/lang/Object;
                        .annotation runtime Ljava/lang/Deprecated;
                        .end annotation
                        """);
        try (var p =
                JadxProject.open(
                        List.of(smali), JadxProject.Options.defaults(), OpenListener.NONE)) {
            var r = p.classCode("Lcom/a/package-info;");
            assertThat(r.code()).contains("package com.a;");
            assertThat(r.annotations()).noneMatch(CodeAnnotation::declaration);
        }
    }

    @Test
    void aQualifiedInnerClassNameLinksEachClassItNames() {
        var r = project.classCode(PKG + "Holder;");
        int at = r.code().indexOf("Outer.Inner inner()");
        assertThat(at).isPositive();
        assertThat(r.annotations())
                .contains(
                        new CodeAnnotation(at, at + 5, NodeKind.CLASS, PKG + "Outer;", false),
                        new CodeAnnotation(
                                at + 6, at + 11, NodeKind.CLASS, PKG + "Outer$Inner;", false));
    }

    @Test
    void lambdasAreRebuiltFromInvokeCustom() {
        var r = project.classCode(PKG + "Lambdas;");
        assertThat(r.code()).contains("return () -> {").doesNotContain("lambda$greeter$0");
    }

    @Test
    void staticFields() {
        var r = project.classCode(PKG + "Config;");
        assertThat(r.code()).contains("public static final String NAME = \"forja\";");
        String counter = PKG + "Config;->counter:I";
        assertThat(r.annotations())
                .filteredOn(a -> a.nodeId().equals(counter))
                .extracting(CodeAnnotation::declaration)
                .containsExactly(true, false, false);
        // A static final field is a constant; a static one alone is a field.
        assertThat(r.annotations())
                .filteredOn(a -> a.nodeId().equals(counter))
                .extracting(CodeAnnotation::kind)
                .containsOnly(NodeKind.FIELD);
        assertThat(r.annotations())
                .filteredOn(a -> a.nodeId().equals(PKG + "Config;->NAME:Ljava/lang/String;"))
                .extracting(CodeAnnotation::kind, CodeAnnotation::declaration)
                .containsExactly(tuple(NodeKind.CONSTANT, true));
    }

    @Test
    void enumValuesAreDeclaredConstants() {
        var r = project.classCode(PKG + "Config$Level;");
        assertThat(r.classId()).isEqualTo(PKG + "Config;");
        assertThat(r.code())
                .contains("    public enum Level {\n        LOW(1),\n        HIGH(9);\n");
        String low = PKG + "Config$Level;->LOW:" + PKG + "Config$Level;";
        String high = PKG + "Config$Level;->HIGH:" + PKG + "Config$Level;";
        // jadx does not mark them as declarations; the adapter finds them, in order.
        assertThat(r.annotations())
                .filteredOn(a -> a.declaration() && a.kind().equals(NodeKind.CONSTANT))
                .extracting(CodeAnnotation::nodeId, a -> text(r, a))
                .containsExactly(
                        tuple(PKG + "Config;->NAME:Ljava/lang/String;", "NAME"),
                        tuple(low, "LOW"),
                        tuple(high, "HIGH"));
        // Where they are used they are constants too.
        assertThat(r.annotations())
                .filteredOn(a -> a.nodeId().equals(low) && !a.declaration())
                .extracting(CodeAnnotation::kind)
                .containsExactly(NodeKind.CONSTANT);
    }

    @Test
    void localsPointToTheirDeclarationInTheSameCode() {
        var r = project.classCode(PKG + "Calc;");
        List<CodeAnnotation> locals =
                r.annotations().stream().filter(a -> a.kind().equals(NodeKind.LOCAL)).toList();
        assertThat(locals).isNotEmpty();
        for (CodeAnnotation use : locals) {
            CodeAnnotation d = decl(r, use.nodeId());
            assertThat(use.nodeId()).isEqualTo(NodeIds.ofLocal(d.start()));
            assertThat(text(r, use)).isEqualTo(text(r, d));
        }
    }

    @ParameterizedTest
    @MethodSource("allClasses")
    void annotationsAreSortedInBoundsAndNameTheirSymbol(String classId) {
        var r = project.classCode(classId);
        int prev = -1;
        for (CodeAnnotation a : r.annotations()) {
            assertThat(a.start()).isGreaterThanOrEqualTo(prev).isLessThan(a.end());
            assertThat(a.end()).isLessThanOrEqualTo(r.code().length());
            prev = a.start();
            String text = text(r, a);
            switch (a.kind()) {
                case NodeKind.METHOD ->
                        assertThat(methodNames(a.nodeId()))
                                .anySatisfy(name -> assertThat(text).matches(renamedOrNot(name)));
                case NodeKind.FIELD, NodeKind.CONSTANT ->
                        assertThat(a.nodeId()).contains("->" + text + ":");
                case NodeKind.CLASS -> assertThat(text).isIn(simpleName(a.nodeId()), "new");
                default -> assertThat(text).matches("[\\p{L}_$][\\p{L}\\p{N}_$.]*");
            }
        }
    }

    @Test
    void unknownClassesAreRejected() {
        assertThatThrownBy(() -> project.classCode("Lcom/Nope;"))
                .isInstanceOf(UnknownNodeException.class);
    }

    /**
     * A name as the APK has it, or as jadx renames it when it cannot be Java: {@code do}, a
     * keyword, is written {@code m0do} (S2-05's fixture).
     */
    private static String renamedOrNot(String name) {
        return "(m\\d+)?" + java.util.regex.Pattern.quote(name);
    }

    /** A method is named as itself; a constructor as its class, {@code super} or {@code this}. */
    private static List<String> methodNames(String methodId) {
        String member = methodId.substring(methodId.indexOf("->") + 2);
        String name = member.substring(0, member.indexOf('('));
        if (!name.equals("<init>")) return List.of(name);
        return List.of(simpleName(methodId.substring(0, methodId.indexOf("->"))), "super", "this");
    }

    private static String simpleName(String classId) {
        String raw = classId.substring(1, classId.length() - 1);
        return raw.substring(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('$')) + 1);
    }

    private static CodeAnnotation decl(ClassCodeResult r, String nodeId) {
        return one(r, a -> a.declaration() && a.nodeId().equals(nodeId));
    }

    private static CodeAnnotation one(ClassCodeResult r, Predicate<CodeAnnotation> p) {
        List<CodeAnnotation> found = r.annotations().stream().filter(p).toList();
        assertThat(found).hasSize(1);
        return found.getFirst();
    }

    private static String text(ClassCodeResult r, CodeAnnotation a) {
        return r.code().substring(a.start(), a.end());
    }
}
